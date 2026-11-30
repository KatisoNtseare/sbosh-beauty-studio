import mongoose from "mongoose";
import type { CatalogueExtra, ExtraSelection } from "@/lib/catalogue-pricing";
import { calculateCatalogueTotal, calculateExtraLines, calculatePackagePrice } from "@/lib/catalogue-pricing";
import Service from "@/models/Service";
import ServicePackage from "@/models/ServicePackage";
import Extra from "@/models/Extra";
import { defaultCatalogueImage } from "@/lib/brand";

const catalogueImage = (image?: string) => image && image !== "/images/hero.jpg" ? image : defaultCatalogueImage;

type PricedService = {
  _id: mongoose.Types.ObjectId | string;
  name: string;
  price?: number;
  priceConfirmed?: boolean;
  active?: boolean;
  image?: string;
  description?: string;
  fullDescription?: string;
  category?: string;
  classification?: string;
};

function basePrice(service: PricedService) {
  return service.priceConfirmed && typeof service.price === "number" ? service.price : null;
}

export function buildServiceQuote(service: PricedService) {
  if (service.active === false) throw new Error("That service is no longer available.");
  const price = basePrice(service);
  return {
    service: {
      id: service._id,
      name: service.name,
      description: service.description ?? "",
      fullDescription: service.fullDescription ?? "",
      image: catalogueImage(service.image),
      price: service.price,
      priceConfirmed: price !== null,
      category: service.category ?? "Nail care",
      classification: service.classification,
      components: [],
      isPackage: false,
    },
    price,
  };
}

export function validatePackageFields(body: Record<string, unknown>) {
  const name = String(body.name ?? "").trim();
  const description = String(body.description ?? "").trim();
  const displayOrder = body.displayOrder == null ? 0 : Number(body.displayOrder);
  if (name.length < 3 || name.length > 120 || description.length > 1000 || !Number.isInteger(displayOrder) || displayOrder < 0 || displayOrder > 10_000 || !Array.isArray(body.serviceIds) || body.serviceIds.length < 2 || body.serviceIds.length > 8) return null;
  const serviceIds = body.serviceIds.map(String);
  if (serviceIds.some((id) => !mongoose.isValidObjectId(id)) || new Set(serviceIds.map((id) => id.toLowerCase())).size !== serviceIds.length) return null;
  return { name, description, displayOrder, active: body.active !== false, serviceIds };
}

export function buildPackageQuote(servicePackage: {
  _id: mongoose.Types.ObjectId | string;
  name: string;
  description?: string;
  image?: string;
}, components: PricedService[]) {
  if (!components.length || components.some((component) => component.active === false)) throw new Error("This package is no longer available.");
  const prices = components.map(basePrice);
  const price = calculatePackagePrice(prices);
  return {
    service: {
      id: servicePackage._id,
      name: servicePackage.name,
      description: servicePackage.description ?? "",
      fullDescription: components.map((component) => component.name).join(" + "),
      image: catalogueImage(servicePackage.image),
      category: "Combination Packages",
      price: price ?? undefined,
      priceConfirmed: price !== null,
      isPackage: true,
      components: components.map((component) => ({ id: component._id, name: component.name, price: component.priceConfirmed ? component.price : undefined })),
    },
    price,
  };
}

type CatalogueRequest = { serviceId?: string; packageId?: string };

async function loadSingleCatalogueQuote(input: CatalogueRequest) {
  const serviceId = input.serviceId?.trim() ?? "";
  const packageId = input.packageId?.trim() ?? "";
  if (Boolean(serviceId) === Boolean(packageId)) throw new Error("Choose one service or package.");
  if ((serviceId && !mongoose.isValidObjectId(serviceId)) || (packageId && !mongoose.isValidObjectId(packageId))) throw new Error("Choose a valid service or package.");
  if (serviceId) {
    const service = await Service.findOne({ _id: serviceId, active: true }).lean();
    if (!service) throw new Error("That service is no longer available.");
    return buildServiceQuote(service as unknown as PricedService);
  }
  const item = await ServicePackage.findOne({ _id: packageId, active: true }).lean();
  if (!item) throw new Error("That package is no longer available.");
  const components = await Service.find({ _id: { $in: item.serviceIds }, active: true }).lean();
  if (components.length !== item.serviceIds.length) throw new Error("This package has services that are no longer available.");
  return buildPackageQuote(item, components as unknown as PricedService[]);
}

async function loadSelectedExtras(selections: ExtraSelection[]) {
  if (!Array.isArray(selections) || selections.length > 20) throw new Error("Choose valid extras.");
  if (selections.some((selection) => !selection || typeof selection.extraId !== "string" || !mongoose.isValidObjectId(selection.extraId))) throw new Error("An extra selection is invalid.");
  const normalizedSelections = selections.map((selection) => ({ ...selection, extraId: selection.extraId.toLowerCase() }));
  const extras = normalizedSelections.length
    ? await Extra.find({ _id: { $in: normalizedSelections.map((selection) => selection.extraId) }, active: true, unitPrice: { $type: "number", $gt: 0 } }).lean()
    : [];
  const catalogue: CatalogueExtra[] = extras.map((extra) => ({
    _id: String(extra._id), key: extra.key, name: extra.name, unitPrice: extra.unitPrice, method: extra.method,
  }));
  if (catalogue.length !== normalizedSelections.length) throw new Error("That extra is no longer available.");
  return calculateExtraLines(catalogue, normalizedSelections);
}

export async function loadCatalogueQuote(input: CatalogueRequest & { items?: unknown[]; extras?: ExtraSelection[] }) {
  let requests: CatalogueRequest[];
  if (!input.items) {
    requests = [{ serviceId: input.serviceId, packageId: input.packageId }];
  } else {
    if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 8) throw new Error("Choose between one and eight services or packages.");
    requests = input.items.map((raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("A cart item is invalid.");
      const item = raw as Record<string, unknown>;
      const serviceId = typeof item.serviceId === "string" ? item.serviceId : "";
      const packageId = typeof item.packageId === "string" ? item.packageId : "";
      if (Boolean(serviceId) === Boolean(packageId) || item.extras !== undefined) throw new Error("A cart item is invalid.");
      return { ...(serviceId ? { serviceId } : { packageId }) };
    });
  }
  const [quotes, extras] = await Promise.all([
    Promise.all(requests.map(loadSingleCatalogueQuote)),
    loadSelectedExtras(input.extras ?? []),
  ]);
  const items = quotes.map((quote, index) => ({
    id: quote.service.id,
    kind: requests[index].packageId ? "package" : "service",
    name: quote.service.name,
    price: quote.service.price,
    priceConfirmed: quote.service.priceConfirmed,
  }));
  const baseTotal = quotes.some((quote) => quote.price === null) ? null : quotes.reduce((sum, quote) => sum + (quote.price ?? 0), 0);
  const totalPrice = calculateCatalogueTotal(baseTotal, extras.map((line) => line.subtotal));
  const names = quotes.map((quote) => quote.service.name);
  const service = quotes.length === 1 ? quotes[0].service : {
    id: quotes[0].service.id,
    name: names.join(" + "),
    description: "",
    fullDescription: names.join(" + "),
    image: quotes[0].service.image,
    price: baseTotal ?? undefined,
    priceConfirmed: baseTotal !== null,
    category: "Booking selection",
    components: quotes.flatMap((quote) => quote.service.components.length ? quote.service.components : [{ id: quote.service.id, name: quote.service.name, price: quote.service.price }]),
    isPackage: false,
  };
  return { service, extras, totalPrice, priceNeedsConfirmation: totalPrice === null, items };
}
