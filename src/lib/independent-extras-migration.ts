import type { Db } from "mongodb";
import Extra from "@/models/Extra";
import { planLegacyExtras, type PlannedExtra } from "@/lib/legacy-extras";

export type IndependentExtrasMigrationPlan = {
  existingExtras: number;
  legacyServicesFound: number;
  plannedExtras: PlannedExtra[];
  extrasToCreate: PlannedExtra[];
  duplicateDefinitionsToMerge: number;
  serviceRecordsToUpdate: number;
  conflicts: string[];
};

export async function inspectIndependentExtrasMigration(database: Db): Promise<IndependentExtrasMigrationPlan> {
  const legacyServices = await database.collection("services").find(
    { extras: { $exists: true } },
    { projection: { _id: 1, extras: 1 } },
  ).toArray();
  const conflicts: string[] = [];
  let plannedExtras: PlannedExtra[] = [];
  try {
    plannedExtras = planLegacyExtras(legacyServices);
  } catch (error) {
    conflicts.push(error instanceof Error ? error.message : "Legacy extra definitions are invalid.");
  }

  const currentExtras = await Extra.find().lean();
  const existingNames = new Set<string>();
  const existingKeys = new Set<string>();
  for (const extra of currentExtras) {
    const normalizedName = extra.name.toLowerCase();
    if (existingNames.has(normalizedName)) conflicts.push(`Duplicate existing extra names conflict at "${extra.name}".`);
    if (existingKeys.has(extra.key)) conflicts.push(`Duplicate existing extra keys conflict at "${extra.key}".`);
    existingNames.add(normalizedName);
    existingKeys.add(extra.key);
  }

  const extrasToCreate: PlannedExtra[] = [];
  for (const item of plannedExtras) {
    const byKey = currentExtras.find((extra) => extra.key === item.key);
    const byName = currentExtras.find((extra) => extra.name.toLowerCase() === item.name.toLowerCase());
    if (byKey && byName && String(byKey._id) !== String(byName._id)) {
      conflicts.push(`Existing extras conflict for "${item.name}".`);
      continue;
    }
    const existing = byKey ?? byName;
    if (!existing) {
      extrasToCreate.push(item);
      continue;
    }
    if (existing.unitPrice !== item.unitPrice || existing.method !== item.method || existing.name.toLowerCase() !== item.name.toLowerCase()) {
      conflicts.push(`Existing extra "${existing.name}" conflicts with its legacy definition.`);
    }
  }

  return {
    existingExtras: currentExtras.length,
    legacyServicesFound: legacyServices.length,
    plannedExtras,
    extrasToCreate,
    duplicateDefinitionsToMerge: plannedExtras.reduce((count, item) => count + Math.max(0, item.serviceIds.length - 1), 0),
    serviceRecordsToUpdate: legacyServices.length,
    conflicts: [...new Set(conflicts)],
  };
}

export async function migrateIndependentExtras(database: Db) {
  const plan = await inspectIndependentExtrasMigration(database);
  if (plan.conflicts.length) throw new Error(plan.conflicts.join(" "));

  for (const item of plan.extrasToCreate) {
    await Extra.create({ key: item.key, name: item.name, nameNormalized: item.name.toLowerCase(), description: item.description, unitPrice: item.unitPrice, method: item.method, active: true });
  }
  for (const item of plan.plannedExtras) {
    const saved = await Extra.findOne({ $or: [{ key: item.key }, { name: item.name }] }).lean();
    if (!saved || saved.unitPrice !== item.unitPrice || saved.method !== item.method || saved.name.toLowerCase() !== item.name.toLowerCase()) {
      throw new Error(`Could not verify migrated extra "${item.name}". Legacy service data was retained.`);
    }
  }

  const result = await database.collection("services").updateMany({ extras: { $exists: true } }, { $unset: { extras: "" } });
  return {
    independentExtrasCreated: plan.extrasToCreate.length,
    duplicateDefinitionsMerged: plan.duplicateDefinitionsToMerge,
    servicesUpdated: result.modifiedCount,
    historicalBookingsChanged: 0,
  };
}
