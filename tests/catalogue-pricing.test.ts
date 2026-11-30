import { describe, expect, it } from "vitest";
import { calculateCatalogueTotal, calculateExtraLines, calculatePackagePrice } from "@/lib/catalogue-pricing";
import { buildPackageQuote, buildServiceQuote, validatePackageFields } from "@/lib/catalogue";
import { validateExtraFields, validateServiceFields } from "@/lib/domain";
import { initialCatalogueExtras, initialCataloguePackages, initialCatalogueServices } from "@/lib/catalogue-seed-data";

const extras = [
  { _id: "extra-1", key: "nail-art", name: "Nail Art", unitPrice: 10, method: "PER_NAIL" as const },
  { _id: "extra-2", key: "chrome", name: "Chrome", unitPrice: 10, method: "PER_NAIL" as const },
  { _id: "extra-3", key: "3d-effect", name: "3D Effect", unitPrice: 15, method: "PER_NAIL" as const },
  { _id: "extra-4", key: "rhinestones", name: "Rhinestones", unitPrice: 10, method: "PER_NAIL" as const },
];

describe("catalogue pricing", () => {
  it("contains all approved services and prices without inventing the pending prices", () => {
    expect(initialCatalogueServices.filter((service) => service.price !== undefined).map(({ name, price }) => [name, price])).toEqual([
      ["Plain Short Set", 150], ["Plain Medium Set", 180], ["Plain Long & Extra Long Set", 200], ["Ombré", 230], ["French", 250],
      ["Plain Pedicure", 120], ["French Pedicure", 150], ["Plain Gel X Set", 140], ["Plain Gel Overlay", 130],
      ["Plain Gel Pedicure", 100], ["Buff & Shine", 100], ["Gel French Set", 130], ["Gel French Pedicure", 120],
    ]);
    expect(initialCatalogueServices.filter((service) => service.price === undefined).map((service) => service.name)).toEqual(["Acrylic Infills", "Acrylic Removal / Soak-Off", "Gel Removal", "Nail Repair"]);
    expect(initialCatalogueServices.every((service) => service.category !== "Setup placeholder")).toBe(true);
    expect(initialCatalogueServices.every((service) => !("extras" in service))).toBe(true);
    expect(initialCatalogueExtras.map(({ key, unitPrice, method }) => [key, unitPrice, method])).toEqual([
      ["nail-art", 10, "PER_NAIL"], ["rhinestones", 10, "PER_NAIL"], ["chrome", 10, "PER_NAIL"],
      ["3d-effect", 15, "PER_NAIL"], ["marble-effect", undefined, "PER_DESIGN"],
    ]);
    expect(initialCatalogueExtras.find((extra) => extra.key === "marble-effect")).toMatchObject({ active: false });
    expect(initialCatalogueServices.find((service) => service.name === "Ombré")?.images?.map((image) => image.filename)).toEqual(["IMG-20261027-WA0005.jpg"]);
    expect(initialCatalogueServices.find((service) => service.name === "Plain Short Set")?.images).toEqual([]);
    expect(initialCatalogueServices.find((service) => service.name === "Plain Long & Extra Long Set")?.images).toEqual([]);
  });

  it("declares the approved five packages with component-derived prices", () => {
    const priceByName = new Map(initialCatalogueServices.map((service) => [service.name, service.price ?? null]));
    expect(initialCataloguePackages.map((item) => [item.name, calculatePackagePrice(item.serviceNames.map((name) => priceByName.get(name) ?? null))])).toEqual([
      ["Plain Acrylic + Plain Pedicure", 270], ["Ombré + Plain Pedicure", 350], ["French + French Pedicure", 400], ["Plain Gel + Plain Gel Pedicure", 240], ["Gel French + Gel French Pedicure", 250],
    ]);
  });

  it("calculates nail art and per-design extras at their configured units", () => {
    expect(calculateExtraLines(extras, [{ extraId: "extra-1", quantity: 2 }, { extraId: "extra-3", quantity: 1 }])).toMatchObject([
      { name: "Nail Art", unitPrice: 10, method: "PER_NAIL", quantity: 2, subtotal: 20 },
      { name: "3D Effect", unitPrice: 15, method: "PER_NAIL", quantity: 1, subtotal: 15 },
    ]);
    expect(calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 3 }])[0].subtotal).toBe(30);
    expect(calculateExtraLines(extras, [{ extraId: "extra-4", quantity: 2 }])[0].subtotal).toBe(20);
  });

  it("calculates service, package and independent extra prices without service compatibility", () => {
    const service = buildServiceQuote({ _id: "service-1", name: "Plain Short Set", price: 150, priceConfirmed: true, active: true });
    const packageQuote = buildPackageQuote({ _id: "package-1", name: "Nail pair" }, [
      { _id: "service-1", name: "Plain Short Set", price: 150, priceConfirmed: true },
      { _id: "service-2", name: "Pedicure", price: 120, priceConfirmed: true },
    ]);
    const selected = calculateExtraLines(extras, [{ extraId: "extra-1", quantity: 5 }, { extraId: "extra-2", quantity: 2 }, { extraId: "extra-3", quantity: 1 }]);
    expect(calculateCatalogueTotal(service.price, selected.map((line) => line.subtotal))).toBe(235);
    expect(calculateCatalogueTotal(packageQuote.price, selected.map((line) => line.subtotal))).toBe(355);
    expect(service.service).not.toHaveProperty("extras");
    expect(packageQuote.service).not.toHaveProperty("extras");
  });

  it("rejects unavailable, duplicate and invalid quantity selections", () => {
    expect(() => calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 0 }])).toThrow();
    expect(() => calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 11 }])).toThrow();
    expect(() => calculateExtraLines(extras, [{ extraId: "unavailable", quantity: 1 }])).toThrow();
    expect(() => calculateExtraLines(extras, [{ extraId: "extra-2", quantity: 1 }, { extraId: "extra-2", quantity: 2 }])).toThrow();
    expect(buildServiceQuote({ _id: "service-1", name: "Buff & Shine", price: 100, priceConfirmed: true, active: true }).price).toBe(100);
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
    expect(validateExtraFields({ key: "3d-effect", name: "3D Effect", unitPrice: "15", method: "PER_NAIL" })).toMatchObject({ key: "3d-effect", unitPrice: 15, method: "PER_NAIL", active: true });
    expect(validateExtraFields({ key: "bad key", name: "Chrome", unitPrice: 20, method: "PER_NAIL" })).toBeNull();
    expect(validateExtraFields({ key: "chrome", name: "Chrome", unitPrice: 0, method: "PER_NAIL" })).toBeNull();
    expect(validateExtraFields({ key: "chrome", name: "Chrome", unitPrice: 20, method: "PER_SERVICE" })).toBeNull();
    expect(validateExtraFields({ key: "marble-effect", name: "Marble Effect", method: "PER_DESIGN", active: false })).toMatchObject({ active: false, unitPrice: undefined });
    expect(validateExtraFields({ key: "marble-effect", name: "Marble Effect", method: "PER_DESIGN", active: true })).toBeNull();
    expect(validateExtraFields({ key: "chrome", name: "Chrome", unitPrice: 10, method: "PER_NAIL", images: [{ url: "https://example.com/image.jpg", isPrimary: true }] })).toBeNull();
  });

  it("calculates package values as exact combined prices without a discount", () => {
    expect(calculatePackagePrice([150, 120])).toBe(270);
    expect(calculatePackagePrice([230, 120])).toBe(350);
    expect(calculatePackagePrice([250, 150])).toBe(400);
    expect(calculatePackagePrice([140, 100])).toBe(240);
    expect(calculatePackagePrice([130, 120])).toBe(250);
    expect(calculatePackagePrice([null, 100])).toBeNull();
  });

  it("validates package composition, distinct services, and no price override", () => {
    expect(validatePackageFields({ name: "French pair", serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"], additionalDurationMinutes: 60 })).toMatchObject({ serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"] });
    expect(validatePackageFields({ name: "French pair", serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"] })).not.toHaveProperty("additionalDurationMinutes");
    expect(validatePackageFields({ name: "Bad pair", serviceIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439011"] })).toBeNull();
  });
});
