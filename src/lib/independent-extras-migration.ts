import type { Db } from "mongodb";
import Extra from "@/models/Extra";
import { planLegacyExtras } from "@/lib/legacy-extras";

export async function migrateIndependentExtras(database: Db) {
  const legacyServices = await database.collection("services").find(
    { extras: { $exists: true, $ne: [] } },
    { projection: { _id: 1, extras: 1 } },
  ).toArray();
  const planned = planLegacyExtras(legacyServices);
  const currentExtras = await Extra.find().lean();
  const existingNames = new Set<string>();

  for (const extra of currentExtras) {
    const normalizedName = extra.name.toLowerCase();
    if (existingNames.has(normalizedName)) throw new Error(`Duplicate existing extra names conflict at "${extra.name}". No service extras were removed.`);
    existingNames.add(normalizedName);
  }

  const toCreate: typeof planned = [];
  for (const item of planned) {
    const byKey = currentExtras.find((extra) => extra.key === item.key);
    const byName = currentExtras.find((extra) => extra.name.toLowerCase() === item.name.toLowerCase());
    if (byKey && byName && String(byKey._id) !== String(byName._id)) throw new Error(`Existing extras conflict for "${item.name}". No service extras were removed.`);
    const existing = byKey ?? byName;
    if (existing) {
      if (existing.unitPrice !== item.unitPrice || existing.method !== item.method || existing.name.toLowerCase() !== item.name.toLowerCase()) {
        throw new Error(`Existing extra "${existing.name}" conflicts with its legacy definition. No service extras were removed.`);
      }
    } else toCreate.push(item);
  }

  for (const item of toCreate) {
    await Extra.create({ key: item.key, name: item.name, nameNormalized: item.name.toLowerCase(), description: item.description, unitPrice: item.unitPrice, method: item.method, active: true });
  }
  for (const item of planned) {
    const saved = await Extra.findOne({ $or: [{ key: item.key }, { name: item.name }] }).lean();
    if (!saved || saved.unitPrice !== item.unitPrice || saved.method !== item.method || saved.name.toLowerCase() !== item.name.toLowerCase()) {
      throw new Error(`Could not verify migrated extra "${item.name}". Legacy service data was retained.`);
    }
  }

  const result = await database.collection("services").updateMany({ extras: { $exists: true } }, { $unset: { extras: "" } });
  return {
    independentExtrasCreated: toCreate.length,
    duplicateDefinitionsMerged: planned.reduce((count, item) => count + Math.max(0, item.serviceIds.length - 1), 0),
    servicesUpdated: result.modifiedCount,
    historicalBookingsChanged: 0,
  };
}
