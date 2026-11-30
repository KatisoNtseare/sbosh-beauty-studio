type LegacyExtra = { key?: unknown; name?: unknown; unitPrice?: unknown; method?: unknown; description?: unknown };
type LegacyService = { _id: unknown; extras?: unknown };
export type PlannedExtra = { key: string; name: string; description: string; unitPrice: number; method: "PER_NAIL" | "PER_DESIGN"; serviceIds: string[] };

function slug(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

export function planLegacyExtras(services: LegacyService[]): PlannedExtra[] {
  const grouped = new Map<string, PlannedExtra>();
  for (const service of services) {
    if (!Array.isArray(service.extras)) throw new Error(`Service ${String(service._id)} has malformed legacy extras.`);
    for (const value of service.extras) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Service ${String(service._id)} has a malformed legacy extra.`);
      const extra = value as LegacyExtra;
      const name = typeof extra.name === "string" ? extra.name.trim() : "";
      const unitPrice = Number(extra.unitPrice);
      const method = extra.method;
      const key = slug(name) || slug(typeof extra.key === "string" ? extra.key : "");
      if (!key || name.length < 2 || name.length > 100 || !Number.isSafeInteger(unitPrice) || unitPrice < 1 || !["PER_NAIL", "PER_DESIGN"].includes(String(method))) {
        throw new Error(`Service ${String(service._id)} has a legacy extra with invalid name, price or method.`);
      }
      const existing = grouped.get(key);
      if (existing && (existing.name.toLowerCase() !== name.toLowerCase() || existing.unitPrice !== unitPrice || existing.method !== method)) {
        throw new Error(`Conflicting legacy definitions for extra "${name}" (${key}). No service extras were removed.`);
      }
      if (existing) {
        if (!existing.serviceIds.includes(String(service._id))) existing.serviceIds.push(String(service._id));
        if (!existing.description && typeof extra.description === "string") existing.description = extra.description.trim().slice(0, 500);
      } else {
        grouped.set(key, {
          key, name, description: typeof extra.description === "string" ? extra.description.trim().slice(0, 500) : "",
          unitPrice, method: method as PlannedExtra["method"], serviceIds: [String(service._id)],
        });
      }
    }
  }
  return [...grouped.values()];
}
