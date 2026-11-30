import mongoose from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { validAdminSession } from "@/lib/admin-auth";
import { cloudinaryPublicId, destroyCloudinaryImage } from "@/lib/cloudinary";
import Service from "@/models/Service";
import { defaultCatalogueImage } from "@/lib/brand";
import { normalizeServiceImages, serviceImageFields, isDefaultServiceImage } from "@/lib/service-images";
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
    const form = await request.formData(); const file = form.get("file");
    await connectDb();
    const service = await Service.findById(id);
    if (!service) return Response.json({ error: "Service not found." }, { status: 404 });
    const current = normalizeServiceImages(service.toObject());
    const previousPrimary = current.find((image) => image.isPrimary)!;
    const gallery = current.filter((image) => !image.isPrimary);
    if (!isDefaultServiceImage(previousPrimary) && gallery.length >= 2) return Response.json({ error: "Remove a gallery image before replacing the primary image." }, { status: 400 });
    uploaded = await uploadServiceImageToCloudinary(file);
    if (!isDefaultServiceImage(previousPrimary)) {
      const nextOrder = Math.max(0, ...gallery.map((image) => image.displayOrder)) + 1;
      gallery.push({ ...previousPrimary, isPrimary: false, displayOrder: nextOrder });
    }
    const images = [
      { id: "", url: uploaded.url, publicId: uploaded.publicId, alt: service.name, isPrimary: true, displayOrder: 0 },
      ...gallery,
    ];
    service.set(serviceImageFields(service.toObject(), images));
    await service.save();
    return Response.json({ service: serviceImageResponse(service) });
  } catch (error) {
    const cleanupWarning = uploaded && !(await destroyCloudinaryImage(uploaded.publicId).catch(() => false))
      ? " The uploaded image may still remain in Cloudinary."
      : "";
    if (error instanceof ServiceImageUploadError) {
      return Response.json({ error: `${error.message}${cleanupWarning}` }, { status: error.status });
    }
    return Response.json({ error: `Image could not be uploaded.${cleanupWarning}` }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid service." }, { status: 400 });
    await connectDb(); const service = await Service.findById(id);
    if (!service) return Response.json({ error: "Service not found." }, { status: 404 });
    const current = normalizeServiceImages(service.toObject());
    const previousPrimary = current.find((image) => image.isPrimary)!;
    const gallery = current.filter((image) => !image.isPrimary);
    const promoted = gallery.shift();
    const images = promoted
      ? [{ ...promoted, isPrimary: true, displayOrder: 0 }, ...gallery]
      : normalizeServiceImages({ _id: service.id, name: service.name, image: defaultCatalogueImage, imagePublicId: "", images: [] });
    service.set(serviceImageFields(service.toObject(), images));
    await service.save();
    const cleanupWarning = previousPrimary.publicId && cloudinaryPublicId(previousPrimary.publicId) && !(await destroyCloudinaryImage(previousPrimary.publicId).catch(() => false))
      ? "The previous Cloudinary image could not be removed."
      : "";
    return Response.json({ service: serviceImageResponse(service), ...(cleanupWarning ? { warning: cleanupWarning } : {}) });
  } catch { return Response.json({ error: "Service image could not be removed." }, { status: 503 }); }
}
