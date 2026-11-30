import { connectDb } from "@/lib/mongodb";
import Service from "@/models/Service";
import ServicePackage from "@/models/ServicePackage";
import Extra from "@/models/Extra";
import { calculatePackagePrice } from "@/lib/catalogue-pricing";
import type { Types } from "mongoose";
import { defaultCatalogueImage } from "@/lib/brand";
import { normalizeServiceImages, type ServiceImage } from "@/lib/service-images";

const catalogueImage = (image?: string) => image && image !== "/images/hero.jpg" ? image : defaultCatalogueImage;

type ServiceRow = { _id: Types.ObjectId; name: string; description?: string; fullDescription?: string; image?: string; images?: ServiceImage[]; price?: number; priceConfirmed?: boolean; category?: string; displayOrder?: number };
type PackageRow = { _id: Types.ObjectId; name: string; description?: string; image?: string; serviceIds: Types.ObjectId[]; displayOrder?: number };
type ExtraImageRow = { _id?: unknown; url: string; publicId?: string; alt?: string; isPrimary?: boolean; displayOrder?: number };
type ExtraRow = { _id: Types.ObjectId; key: string; name: string; description?: string; fullDescription?: string; image?: string; images?: ExtraImageRow[]; unitPrice?: number; method: "PER_NAIL" | "PER_DESIGN"; displayOrder?: number };

export async function GET() {
  try {
    await connectDb();
    const [services, packages, extras] = await Promise.all([
      Service.find({ active: true }).select("name description fullDescription image images price priceConfirmed priceLabel minimumPrice maximumPrice classification category displayOrder").sort({ displayOrder: 1, name: 1 }).lean(),
      ServicePackage.find({ active: true }).sort({ displayOrder: 1, name: 1 }).lean(),
      Extra.find({ active: true, unitPrice: { $type: "number", $gt: 0 } }).select("key name description fullDescription image images unitPrice method displayOrder").sort({ displayOrder: 1, name: 1 }).lean(),
    ]);
    const serviceRows = services as unknown as ServiceRow[];
    const packageRows = packages as unknown as PackageRow[];
    const extraRows = extras as unknown as ExtraRow[];
    const serviceById = new Map(serviceRows.map((service) => [String(service._id), service]));
    const packageOptions = packageRows.flatMap((item) => {
      const components = item.serviceIds.map((id: Types.ObjectId) => serviceById.get(String(id))).filter((value): value is ServiceRow => Boolean(value));
      if (components.length !== item.serviceIds.length) return [];
      const price = calculatePackagePrice(components.map((component) => component.priceConfirmed && typeof component.price === "number" ? component.price : null));
      return [{
        _id: String(item._id), name: item.name, description: item.description, image: catalogueImage(item.image),
        category: "Combination Packages", isPackage: true,
        price, priceConfirmed: price !== null,
        serviceIds: components.map((component) => String(component._id)),
        components: components.map((component) => ({ _id: String(component._id), name: component.name, price: component.priceConfirmed ? component.price : undefined, priceConfirmed: component.priceConfirmed })),
        displayOrder: item.displayOrder,
      }];
    });
    return Response.json({ services: serviceRows.map((item) => {
      const images = normalizeServiceImages(item);
      const primary = images.find((image) => image.isPrimary)!;
      return {
        ...item,
        _id: String(item._id),
        image: catalogueImage(primary.url),
        images: images.map(({ id, url, alt, isPrimary, displayOrder }) => ({ id, url: catalogueImage(url), alt, isPrimary, displayOrder })),
        isPackage: false,
      };
    }), packages: packageOptions, extras: extraRows.flatMap((item) => {
      if (typeof item.unitPrice !== "number") return [];
      const images = [...(item.images ?? [])].sort((left, right) => (left.isPrimary ? -1 : right.isPrimary ? 1 : (left.displayOrder ?? 0) - (right.displayOrder ?? 0)));
      const primary = images.find((image) => image.isPrimary) ?? images[0];
      return [{
        ...item,
        _id: String(item._id),
        image: catalogueImage(primary?.url ?? item.image),
        images: images.map(({ _id, url, publicId, alt, isPrimary, displayOrder }) => ({ id: String(_id ?? url), url: catalogueImage(url), publicId: publicId ?? "", alt: alt ?? item.name, isPrimary: isPrimary === true, displayOrder: displayOrder ?? 0 })),
      }];
    }) });
  } catch {
    return Response.json({ error: "Services are temporarily unavailable." }, { status: 503 });
  }
}
