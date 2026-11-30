import mongoose from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { validAdminSession } from "@/lib/admin-auth";
import { cloudinaryPublicId, destroyCloudinaryImage } from "@/lib/cloudinary";
import Service from "@/models/Service";
import { normalizeGalleryOrder, normalizeServiceImages, serviceImageFields, isDefaultServiceImage } from "@/lib/service-images";
import { ServiceImageUploadError, uploadServiceImageToCloudinary } from "@/lib/service-image-upload";

type Context = { params: Promise<{ id: string }> };

function serviceImageResponse(service: InstanceType<typeof Service>) {
  const raw = service.toObject();
  const images = normalizeServiceImages(raw);
  const primary = images.find((image) => image.isPrimary)!;
  return {
    _id: String(service._id),
    image: primary.url,
    imagePublicId: primary.publicId,
    images,
  };
}

export async function POST(request: Request, { params }: Context) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  let uploaded: { url: string; publicId: string } | null = null;
  try {
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid service." }, { status: 400 });
    const form = await request.formData();
    await connectDb();
    const service = await Service.findById(id);
    if (!service) return Response.json({ error: "Service not found." }, { status: 404 });

    const current = normalizeServiceImages(service.toObject());
    const primary = current.find((image) => image.isPrimary)!;
    const gallery = current.filter((image) => !image.isPrimary);
    if (gallery.length >= 2) return Response.json({ error: "A service can have one primary image and up to two gallery images. Remove a gallery image before adding another." }, { status: 400 });
    uploaded = await uploadServiceImageToCloudinary(form.get("file"));
    const hasRealImage = !isDefaultServiceImage(primary);
    const newImage = {
      id: "",
      url: uploaded.url,
      publicId: uploaded.publicId,
      alt: service.name,
      isPrimary: !hasRealImage,
      displayOrder: hasRealImage ? Math.max(0, ...gallery.map((image) => image.displayOrder)) + 1 : 0,
    };
    const images = hasRealImage
      ? [primary, ...gallery, newImage]
      : [newImage];
    service.set(serviceImageFields(service.toObject(), images));
    await service.save();
    return Response.json({ service: serviceImageResponse(service) }, { status: 201 });
  } catch (error) {
    const cleanupWarning = uploaded && !(await destroyCloudinaryImage(uploaded.publicId).catch(() => false))
      ? " The uploaded image may still remain in Cloudinary."
      : "";
    if (error instanceof ServiceImageUploadError) {
      return Response.json({ error: `${error.message}${cleanupWarning}` }, { status: error.status });
    }
    return Response.json({ error: `Gallery image could not be uploaded.${cleanupWarning}` }, { status: 503 });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid service." }, { status: 400 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return Response.json({ error: "Invalid gallery update." }, { status: 400 });
      body = parsed as Record<string, unknown>;
    } catch {
      return Response.json({ error: "Invalid gallery update." }, { status: 400 });
    }

    await connectDb();
    const service = await Service.findById(id);
    if (!service) return Response.json({ error: "Service not found." }, { status: 404 });
    const current = normalizeServiceImages(service.toObject());
    const primary = current.find((image) => image.isPrimary)!;
    let next: ReturnType<typeof normalizeServiceImages> | null = null;

    if (body.action === "promote") {
      const imageId = typeof body.imageId === "string" ? body.imageId : "";
      const selected = current.find((image) => image.id === imageId && !image.isPrimary);
      if (!selected) return Response.json({ error: "Gallery image not found." }, { status: 404 });
      const gallery = current.filter((image) => !image.isPrimary && image.id !== selected.id);
      if (!isDefaultServiceImage(primary)) {
        gallery.push({
          ...primary,
          isPrimary: false,
          displayOrder: Math.max(0, ...gallery.map((image) => image.displayOrder), selected.displayOrder) + 1,
        });
      }
      next = [
        { ...selected, isPrimary: true, displayOrder: 0 },
        ...gallery.sort((left, right) => left.displayOrder - right.displayOrder),
      ];
    } else if (body.action === "order") {
      if (!Array.isArray(body.images)) return Response.json({ error: "Provide every gallery image and a unique display order." }, { status: 400 });
      const order: Array<{ id: string; displayOrder: number }> = [];
      for (const item of body.images) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return Response.json({ error: "Provide every gallery image and a unique display order." }, { status: 400 });
        const row = item as Record<string, unknown>;
        if (typeof row.id !== "string" || typeof row.displayOrder !== "number") return Response.json({ error: "Provide every gallery image and a unique display order." }, { status: 400 });
        order.push({ id: row.id, displayOrder: row.displayOrder });
      }
      next = normalizeGalleryOrder(current, order);
      if (!next) return Response.json({ error: "Gallery image orders must be unique positive whole numbers, and every image must be included." }, { status: 400 });
    } else {
      return Response.json({ error: "Invalid gallery update." }, { status: 400 });
    }

    service.set(serviceImageFields(service.toObject(), next));
    await service.save();
    return Response.json({ service: serviceImageResponse(service) });
  } catch {
    return Response.json({ error: "Gallery images could not be updated." }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    const imageId = new URL(request.url).searchParams.get("imageId");
    if (!mongoose.isValidObjectId(id) || !imageId) return Response.json({ error: "Invalid service image." }, { status: 400 });
    await connectDb();
    const service = await Service.findById(id);
    if (!service) return Response.json({ error: "Service not found." }, { status: 404 });
    const current = normalizeServiceImages(service.toObject());
    const removed = current.find((image) => image.id === imageId);
    if (!removed) return Response.json({ error: "Service image not found." }, { status: 404 });

    let next: ReturnType<typeof normalizeServiceImages>;
    if (removed.isPrimary) {
      const gallery = current.filter((image) => !image.isPrimary);
      const promoted = gallery.shift();
      next = promoted
        ? [{ ...promoted, isPrimary: true, displayOrder: 0 }, ...gallery]
        : normalizeServiceImages({ _id: service.id, name: service.name, image: "", imagePublicId: "", images: [] });
    } else {
      next = current.filter((image) => image.id !== imageId);
    }

    service.set(serviceImageFields(service.toObject(), next));
    await service.save();
    const cleanupWarning = removed.publicId && cloudinaryPublicId(removed.publicId) && !(await destroyCloudinaryImage(removed.publicId).catch(() => false))
      ? "The image was removed from the service, but its Cloudinary asset could not be deleted."
      : "";
    return Response.json({ service: serviceImageResponse(service), ...(cleanupWarning ? { warning: cleanupWarning } : {}) });
  } catch {
    return Response.json({ error: "Service image could not be removed." }, { status: 503 });
  }
}
