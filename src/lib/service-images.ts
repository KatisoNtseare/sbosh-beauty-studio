import { defaultCatalogueImage } from "@/lib/brand";

export type ServiceImage = {
  id: string;
  url: string;
  publicId: string;
  alt: string;
  isPrimary: boolean;
  displayOrder: number;
};

type ServiceImageRecord = {
  _id?: unknown;
  id?: unknown;
  url?: unknown;
  publicId?: unknown;
  alt?: unknown;
  isPrimary?: unknown;
  displayOrder?: unknown;
};

type ServiceImageSource = {
  _id?: unknown;
  name?: unknown;
  image?: unknown;
  imagePublicId?: unknown;
  images?: unknown;
};

export function isDefaultServiceImage(image: Pick<ServiceImage, "url" | "publicId">) {
  return !image.publicId && (!image.url || image.url === defaultCatalogueImage || image.url === "/images/hero.jpg");
}

export function normalizeServiceImages(service: ServiceImageSource): ServiceImage[] {
  const stored = Array.isArray(service.images)
    ? service.images.filter((image): image is ServiceImageRecord => Boolean(image && typeof image === "object"))
    : [];
  const images = stored.flatMap((image, index) => {
    if (typeof image.url !== "string" || !image.url) return [];
    const displayOrder = Number(image.displayOrder);
    return [{
      id: String(image._id ?? image.id ?? `image-${index + 1}`),
      url: image.url,
      publicId: typeof image.publicId === "string" ? image.publicId : "",
      alt: typeof image.alt === "string" ? image.alt : "",
      isPrimary: image.isPrimary === true,
      displayOrder: Number.isInteger(displayOrder) && displayOrder >= 0 ? displayOrder : index,
    }];
  });

  if (images.length) {
    let primaryIndex = images.findIndex((image) => image.isPrimary);
    if (primaryIndex < 0) {
      primaryIndex = images.findIndex((image) => image.url === service.image);
    }
    if (primaryIndex < 0) primaryIndex = 0;
    const primary = images[primaryIndex];
    const sortedGallery = images
      .filter((_, index) => index !== primaryIndex)
      .sort((left, right) => left.displayOrder - right.displayOrder || left.id.localeCompare(right.id));
    const orders = sortedGallery.map((image) => image.displayOrder);
    const hasUniqueValidOrders = orders.every((order) => order >= 1 && order <= 10_000) && new Set(orders).size === orders.length;
    const gallery = sortedGallery.map((image, index) => ({
      ...image,
      isPrimary: false,
      displayOrder: hasUniqueValidOrders ? image.displayOrder : index + 1,
    }));
    return [{ ...primary, isPrimary: true, displayOrder: 0 }, ...gallery];
  }

  const legacyImage = typeof service.image === "string" && service.image
    ? service.image
    : defaultCatalogueImage;
  return [{
    id: `legacy-${String(service._id ?? "service")}`,
    url: legacyImage === "/images/hero.jpg" ? defaultCatalogueImage : legacyImage,
    publicId: typeof service.imagePublicId === "string" ? service.imagePublicId : "",
    alt: typeof service.name === "string" ? service.name : "Service",
    isPrimary: true,
    displayOrder: 0,
  }];
}

export function serviceImageFields(service: { images?: unknown; name?: unknown }, images: ServiceImage[]) {
  const stored = Array.isArray(service.images) ? service.images as ServiceImageRecord[] : [];
  const primary = images.find((image) => image.isPrimary);
  if (!primary || images.filter((image) => image.isPrimary).length !== 1) {
    throw new Error("A service must have exactly one primary image.");
  }
  const persistedImages = images.map((image) => {
    const storedId = stored.find((candidate) => String(candidate._id ?? "") === image.id)?._id;
    return {
      ...(storedId ? { _id: storedId } : /^[a-f\d]{24}$/i.test(image.id) ? { _id: image.id } : {}),
      url: image.url,
      publicId: image.publicId,
      alt: image.alt.slice(0, 200) || String(service.name ?? "Service"),
      isPrimary: image.isPrimary,
      displayOrder: image.isPrimary ? 0 : image.displayOrder,
    };
  });
  return {
    images: persistedImages,
    image: primary.url || defaultCatalogueImage,
    imagePublicId: primary.publicId,
  };
}

export function normalizeGalleryOrder(
  images: ServiceImage[],
  order: Array<{ id: string; displayOrder: number }>,
): ServiceImage[] | null {
  const gallery = images.filter((image) => !image.isPrimary);
  if (order.length !== gallery.length) return null;
  const galleryIds = new Set(gallery.map((image) => image.id));
  const submittedIds = new Set<string>();
  const submittedOrders = new Set<number>();
  for (const item of order) {
    if (
      !galleryIds.has(item.id)
      || submittedIds.has(item.id)
      || !Number.isInteger(item.displayOrder)
      || item.displayOrder < 1
      || item.displayOrder > 10_000
      || submittedOrders.has(item.displayOrder)
    ) return null;
    submittedIds.add(item.id);
    submittedOrders.add(item.displayOrder);
  }
  const orderById = new Map(order.map((item) => [item.id, item.displayOrder]));
  return [
    ...images.filter((image) => image.isPrimary).map((image) => ({ ...image, displayOrder: 0 })),
    ...gallery.map((image) => ({ ...image, displayOrder: orderById.get(image.id)! }))
      .sort((left, right) => left.displayOrder - right.displayOrder),
  ];
}
