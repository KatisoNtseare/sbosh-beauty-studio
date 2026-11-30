import { describe, expect, it } from "vitest";
import { defaultCatalogueImage } from "@/lib/brand";
import { normalizeGalleryOrder, normalizeServiceImages } from "@/lib/service-images";

describe("service image normalization", () => {
  it("uses a legacy single image as the primary image", () => {
    expect(normalizeServiceImages({
      _id: "service-1",
      name: "Classic set",
      image: "https://res.cloudinary.com/studio/image/upload/legacy.jpg",
      imagePublicId: "SboshsNailStudio/Services/legacy",
    })).toEqual([{
      id: "legacy-service-1",
      url: "https://res.cloudinary.com/studio/image/upload/legacy.jpg",
      publicId: "SboshsNailStudio/Services/legacy",
      alt: "Classic set",
      isPrimary: true,
      displayOrder: 0,
    }]);
  });

  it("keeps one primary first and orders gallery images by display order", () => {
    const images = normalizeServiceImages({
      _id: "service-2",
      image: "primary.jpg",
      images: [
        { _id: "000000000000000000000001", url: "third.jpg", isPrimary: false, displayOrder: 3 },
        { _id: "000000000000000000000002", url: "primary.jpg", isPrimary: true, displayOrder: 0 },
        { _id: "000000000000000000000003", url: "second.jpg", isPrimary: false, displayOrder: 1 },
        { _id: "000000000000000000000004", url: "conflicting-primary.jpg", isPrimary: true, displayOrder: 2 },
      ],
    });
    expect(images.map(({ url, isPrimary, displayOrder }) => ({ url, isPrimary, displayOrder }))).toEqual([
      { url: "primary.jpg", isPrimary: true, displayOrder: 0 },
      { url: "second.jpg", isPrimary: false, displayOrder: 1 },
      { url: "conflicting-primary.jpg", isPrimary: false, displayOrder: 2 },
      { url: "third.jpg", isPrimary: false, displayOrder: 3 },
    ]);
  });

  it("returns the catalogue fallback as the primary image when a service has none", () => {
    expect(normalizeServiceImages({ _id: "empty", name: "New service" })).toMatchObject([
      { url: defaultCatalogueImage, alt: "New service", isPrimary: true, displayOrder: 0 },
    ]);
  });

  it("normalizes duplicate or invalid gallery orders to a unique ascending sequence", () => {
    const images = normalizeServiceImages({
      _id: "service-4",
      images: [
        { _id: "000000000000000000000001", url: "primary.jpg", isPrimary: true, displayOrder: 0 },
        { _id: "000000000000000000000002", url: "first.jpg", isPrimary: false, displayOrder: 1 },
        { _id: "000000000000000000000003", url: "second.jpg", isPrimary: false, displayOrder: 1 },
      ],
    });
    expect(images.slice(1).map(({ displayOrder }) => displayOrder)).toEqual([1, 2]);
  });
});

describe("service gallery ordering", () => {
  const images = normalizeServiceImages({
    _id: "service-3",
    images: [
      { _id: "000000000000000000000001", url: "primary.jpg", isPrimary: true, displayOrder: 0 },
      { _id: "000000000000000000000002", url: "gallery-one.jpg", isPrimary: false, displayOrder: 1 },
      { _id: "000000000000000000000003", url: "gallery-two.jpg", isPrimary: false, displayOrder: 2 },
    ],
  });

  it("saves the submitted order while preserving the primary designation", () => {
    expect(normalizeGalleryOrder(images, [
      { id: "000000000000000000000002", displayOrder: 2 },
      { id: "000000000000000000000003", displayOrder: 1 },
    ])?.map(({ url, isPrimary, displayOrder }) => ({ url, isPrimary, displayOrder }))).toEqual([
      { url: "primary.jpg", isPrimary: true, displayOrder: 0 },
      { url: "gallery-two.jpg", isPrimary: false, displayOrder: 1 },
      { url: "gallery-one.jpg", isPrimary: false, displayOrder: 2 },
    ]);
  });

  it("rejects duplicate, invalid, missing, or unknown gallery order values", () => {
    expect(normalizeGalleryOrder(images, [
      { id: "000000000000000000000002", displayOrder: 1 },
      { id: "000000000000000000000003", displayOrder: 1 },
    ])).toBeNull();
    expect(normalizeGalleryOrder(images, [
      { id: "000000000000000000000002", displayOrder: 0 },
      { id: "000000000000000000000003", displayOrder: 2 },
    ])).toBeNull();
    expect(normalizeGalleryOrder(images, [{ id: "unknown", displayOrder: 1 }])).toBeNull();
  });
});
