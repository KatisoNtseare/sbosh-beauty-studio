export type ExtraMethod = "PER_NAIL" | "PER_DESIGN";
export type CatalogueExtra = { _id: string; key: string; name: string; unitPrice: number; method: ExtraMethod };
export type ExtraSelection = { extraId: string; quantity: number };

export function calculateExtraLines(extras: CatalogueExtra[], selections: ExtraSelection[]) {
  if (!Array.isArray(selections)) throw new Error("Choose valid extras.");
  const seen = new Set<string>();
  return selections.map((selection) => {
    if (!selection || typeof selection.extraId !== "string" || seen.has(selection.extraId)) throw new Error("An extra selection is invalid.");
    seen.add(selection.extraId);
    const extra = extras.find((item) => item._id === selection.extraId);
    if (!extra || !Number.isInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > 10) throw new Error("Choose a valid extra quantity.");
    if (!Number.isSafeInteger(extra.unitPrice) || extra.unitPrice < 1 || !["PER_NAIL", "PER_DESIGN"].includes(extra.method)) throw new Error("The selected extra has invalid catalogue pricing.");
    const subtotal = extra.unitPrice * selection.quantity;
    if (!Number.isSafeInteger(subtotal)) throw new Error("The selected extra price is too high.");
    return { extraId: extra._id, key: extra.key, name: extra.name, method: extra.method, unitPrice: extra.unitPrice, quantity: selection.quantity, subtotal };
  });
}

export function calculateCatalogueTotal(basePrice: number | null, extraSubtotals: number[]) {
  if (basePrice == null) return null;
  const total = extraSubtotals.reduce((sum, value) => sum + value, basePrice);
  if (!Number.isSafeInteger(total)) throw new Error("The booking total is too high.");
  return total;
}

export function calculatePackagePrice(prices: Array<number | null>) {
  if (prices.some((price) => price == null)) return null;
  const total = prices.reduce<number>((sum, price) => sum + (price ?? 0), 0);
  if (!Number.isSafeInteger(total)) throw new Error("The package price is too high.");
  return total;
}
