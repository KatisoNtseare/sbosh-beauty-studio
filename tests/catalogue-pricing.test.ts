import { describe, expect, it } from "vitest";
import { calculateCatalogueTotal, calculateExtraLines, calculatePackagePrice } from "@/lib/catalogue-pricing";
import { buildPackageQuote, buildServiceQuote, validatePackageFields } from "@/lib/catalogue";
import { validateExtraFields, validateServiceFields } from "@/lib/domain";
import { initialCatalogueExtras, initialCataloguePackages, initialCatalogueServices } from "@/lib/catalogue-seed-data";

const extras = [
  { _id: "extra-1", key: "nail-art", name: "Nail Art (Gems/Rhinestones)", unitPrice: 15, method: "PER_NAIL" as const },
  { _id: "extra-2", key: "chrome", name: "Chrome", unitPrice: 20, method: "PER_NAIL" as const },
  { _id: "extra-3", key: "3d-effect", name: "3D Effect", unitPrice: 30, method: "PER_DESIGN" as const },
  { _id: "extra-4", key: "marble-effect", name: "Marble Effect", unitPrice: 10, method: "PER_DESIGN" as const },
];

describe("catalogue pricing", () => {
  it("contains all approved services and prices without inventing the pending prices", () => {
    expect(initialCatalogueServices.filter((service) => service.price !== undefined).map(({ name, price }) => [name, price])).toEqual([
      ["Plain Set", 150], ["Ombré Set", 170], ["French Set", 190], ["Plain Gel Set", 110], ["Gel French Set", 130],
      ["Plain Pedicure", 110], ["French Pedicure", 130], ["Plain Gel Pedicure", 100], ["Gel French Pedicure", 120], ["Buff N' Shine", 70],
    ]);
    expect(initialCatalogueServices.filter((service) => service.price === undefined).map((service) => service.name)).toEqual(["Acrylic Infills", "Acrylic Removal / Soak-Off", "Gel Removal", "Nail Repair"]);
    expect(initialCatalogueServices.every((service) => service.category !== "Setup placeholder")).toBe(true);
    expect(initialCatalogueServices.every((service) => !("extras" in service))).toBe(true);
    expect(initialCatalogueExtras.map(({ key, unitPrice, method }) => [key, unitPrice, method])).toEqual([
      ["nail-art", 15, "PER_NAIL"], ["chrome", 20, "PER_NAIL"], ["3d-effect", 30, "PER_DESIGN"], ["marble-effect", 10, "PER_DESIGN"],
    ]);
  });

  it("declares the approved five packages with component-derived prices", () => {
    const priceByName = new Map(initialCatalogueServices.map((service) => [service.name, service.price ?? null]));
    expect(initialCataloguePackages.map((item) => [item.name, calculatePackagePrice(item.serviceNames.map((name) => priceByName.get(name) ?? null))])).toEqual([
      ["Plain Acrylic + Plain Pedicure", 260], ["Ombré + Plain Pedicure", 280], ["French + French Pedicure", 320], ["Plain Gel + Plain Gel Pedicure", 210], ["Gel French + Gel French Pedicure", 250],
    ]);
  });

  it("calculates nail art and per-design extras at their configured units", () => {
    expect(calculateExtraLines(extras, [{ extraId: "extra-1", quantity: 2 }, { extraId: "extra-3", quantity: 1 }])).toMatchObject([
      { name: "Nail Art (Gems/Rhinestones)", unitPrice: 15, method: "PER_NAIL", quantity: 2, subtotal: 30 },
      { name: "3D Effect", unitPrice: 30, method: "PER_DESIGN", quantity: 1, subtotal: 30 },
    ]);
    expect(calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 3 }])[0].subtotal).toBe(60);
    expect(calculateExtraLines(extras, [{ extraId: "extra-4", quantity: 2 }])[0].subtotal).toBe(20);
  });

  it("calculates service, package and independent extra prices without service compatibility", () => {
    const service = buildServiceQuote({ _id: "service-1", name: "French Set", price: 190, priceConfirmed: true, active: true });
    const packageQuote = buildPackageQuote({ _id: "package-1", name: "Nail pair" }, [
      { _id: "service-1", name: "French Set", price: 190, priceConfirmed: true },
      { _id: "service-2", name: "Pedicure", price: 110, priceConfirmed: true },
    ]);
    const selected = calculateExtraLines(extras, [{ extraId: "extra-1", quantity: 5 }, { extraId: "extra-2", quantity: 2 }, { extraId: "extra-3", quantity: 1 }]);
    expect(calculateCatalogueTotal(service.price, selected.map((line) => line.subtotal))).toBe(335);
    expect(calculateCatalogueTotal(packageQuote.price, selected.map((line) => line.subtotal))).toBe(445);
    expect(service.service).not.toHaveProperty("extras");
    expect(packageQuote.service).not.toHaveProperty("extras");
  });

  it("rejects unavailable, duplicate and invalid quantity selections", () => {
    expect(() => calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 0 }])).toThrow();
    expect(() => calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 11 }])).toThrow();
    expect(() => calculateExtraLines(extras, [{ extraId: "unavailable", quantity: 1 }])).toThrow();
    expect(() => calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 1 }, { extraId: "extra-2", quantity: 2 }])).toThrow();
    expect(buildServiceQuote({ _id: "service-1", name: "Buff N' Shine", price: 70, priceConfirmed: true, active: true }).price).toBe(70);
  });

  it("rejects unsafe extra subtotals and booking totals", () => {
    const highPriced = [{ ...extras[0], unitPrice: Number.MAX_SAFE_INTEGER }];
    expect(() => calculateExtraLines(highPriced, [{ extraId: "extra-1", quantity: 2 }])).toThrow(/too high/);
    expect(() => calculateCatalogueTotal(Number.MAX_SAFE_INTEGER, [1])).toThrow(/too high/);
    expect(() => calculatePackagePrice([Number.MAX_SAFE_INTEGER, 1])).toThrow(/too high/);
  });

  it("keeps unconfirmed catalogue prices explicit and out of totals", () => {
    const service = validateServiceFields({ name: "Nail Repair", category: "Additional Services", durationMinutes: 45, priceConfirmed: false });
    expect(service).toMatchObject({ priceConfirmed: false });
    expect(service).not.toHaveProperty("durationMinutes");
    const quote = buildServiceQuote({ _id: "service-1", name: "Nail Repair", active: true });
    expect(quote.price).toBeNull();
    expect(validateServiceFields({ name: "Nail Repair", priceConfirmed: true })).toBeNull();
  });

  it("validates independent extra keys, method, price and order", () => {
    expect(validateExtraFields({ key: "3d-effect", name: "3D Effect", unitPrice: "30", method: "PER_DESIGN" })).toMatchObject({ key: "3d-effect", unitPrice: 30, method: "PER_DESIGN", active: true });
    expect(validateExtraFields({ key: "bad key", name: "Chrome", unitPrice: 20, method: "PER_NAIL" })).toBeNull();
    expect(validateExtraFields({ key: "chrome", name: "Chrome", unitPrice: 0, method: "PER_NAIL" })).toBeNull();
    expect(validateExtraFields({ key: "chrome", name: "Chrome", unitPrice: 20, method: "PER_SERVICE" })).toBeNull();
  });

  it("calculates package values as exact combined prices without a discount", () => {
    expect(calculatePackagePrice([150, 110])).toBe(260);
    expect(calculatePackagePrice([170, 110])).toBe(280);
    expect(calculatePackagePrice([190, 130])).toBe(320);
    expect(calculatePackagePrice([110, 100])).toBe(210);
    expect(calculatePackagePrice([130, 120])).toBe(250);
    expect(calculatePackagePrice([null, 100])).toBeNull();
  });

  it("validates package composition, distinct services, and no price override", () => {
    expect(validatePackageFields({ name: "French pair", serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"], additionalDurationMinutes: 60 })).toMatchObject({ serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"] });
    expect(validatePackageFields({ name: "French pair", serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"] })).not.toHaveProperty("additionalDurationMinutes");
    expect(validatePackageFields({ name: "Bad pair", serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439011"] })).toBeNull();
  });
});
