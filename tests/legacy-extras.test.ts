import { describe, expect, it } from "vitest";
import { planLegacyExtras } from "@/lib/legacy-extras";

describe("legacy extra migration planning", () => {
  it("merges identical definitions across services without losing their source references", () => {
    const planned = planLegacyExtras([
      { _id: "service-a", extras: [{ key: "nail-art", name: "Nail Art", unitPrice: 15, method: "PER_NAIL" }] },
      { _id: "service-b", extras: [{ key: "nail-art", name: "nail art", unitPrice: 15, method: "PER_NAIL" }] },
      { _id: "service-c", extras: [{ key: "3d-effect", name: "3D Effect", unitPrice: 30, method: "PER_DESIGN" }] },
    ]);
    expect(planned).toEqual([
      { key: "nail-art", name: "Nail Art", description: "", unitPrice: 15, method: "PER_NAIL", serviceIds: ["service-a", "service-b"] },
      { key: "3d-effect", name: "3D Effect", description: "", unitPrice: 30, method: "PER_DESIGN", serviceIds: ["service-c"] },
    ]);
  });

  it("fails safely when legacy definitions disagree on price or method", () => {
    expect(() => planLegacyExtras([
      { _id: "service-a", extras: [{ key: "chrome", name: "Chrome", unitPrice: 20, method: "PER_NAIL" }] },
      { _id: "service-b", extras: [{ key: "chrome", name: "Chrome", unitPrice: 25, method: "PER_NAIL" }] },
    ])).toThrow(/Conflicting legacy definitions/);
    expect(() => planLegacyExtras([
      { _id: "service-a", extras: [{ key: "3d-effect", name: "3D Effect", unitPrice: 30, method: "PER_DESIGN" }] },
      { _id: "service-b", extras: [{ key: "3d-effect", name: "3D Effect", unitPrice: 30, method: "PER_NAIL" }] },
    ])).toThrow(/Conflicting legacy definitions/);
  });

  it("rejects malformed entries before a migration can remove any source data", () => {
    expect(() => planLegacyExtras([{ _id: "service-a", extras: [{ name: "", key: "chrome", unitPrice: 20, method: "PER_NAIL" }] }])).toThrow(/invalid name, price or method/);
  });
});
