import mongoose from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { validAdminSession } from "@/lib/admin-auth";
import Service from "@/models/Service";
import ServicePackage from "@/models/ServicePackage";
import Booking from "@/models/Booking";
import { classifyService, serviceRemovalAction, validateServiceFields } from "@/lib/domain";
import { defaultCatalogueImage } from "@/lib/brand";
import { normalizeServiceImages } from "@/lib/service-images";
import { cloudinaryPublicId, destroyCloudinaryImage } from "@/lib/cloudinary";

function serviceResponse(service: Record<string, unknown>) {
  const clean = { ...service };
  const images = normalizeServiceImages(clean);
  const primary = images.find((image) => image.isPrimary)!;
  clean.image = primary.url || defaultCatalogueImage;
  clean.imagePublicId = primary.publicId;
  clean.images = images;
  delete clean.durationMinutes;
  delete clean.durationConfirmed;
  delete clean.extras;
  return clean;
}

export async function GET() {
  if (!(await validAdminSession())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await connectDb();
    const services = await Service.find().select("name description fullDescription image imagePublicId images priceLabel price priceConfirmed minimumPrice maximumPrice classification category displayOrder active archivedAt createdAt updatedAt").sort({ name: 1 }).lean();
    return Response.json({ services: services.map((service) => serviceResponse({ ...service, classification: service.classification || classifyService(service.category, service.name) })) });
  }
  catch { return Response.json({ error: "Could not load services." }, { status: 503 }); }
}
export async function POST(request: Request) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json(); if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Check the service details." }, { status: 400 });
    const values = validateServiceFields(body);
    if (!values) return Response.json({ error: "Check the service details and price range." }, { status: 400 });
    await connectDb(); const service = await Service.create({
      ...values,
      image: defaultCatalogueImage,
      images: [{ url: defaultCatalogueImage, publicId: "", alt: values.name, isPrimary: true, displayOrder: 0 }],
    });
    return Response.json({ service: serviceResponse(service.toObject()) }, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return Response.json({ error: "A service already uses that name." }, { status: 409 });
    return Response.json({ error: "Service could not be created." }, { status: 503 });
  }
}
export async function PATCH(request: Request) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    const id = body && typeof body === "object" ? (body.id ?? body._id) : undefined;
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof id !== "string" || !mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid service." }, { status: 400 });
    const values = validateServiceFields(body);
    if (!values) return Response.json({ error: "Check the service details and price range." }, { status: 400 });
    await connectDb();
    const update = values.active
      ? { $set: values, $unset: { archivedAt: 1 } }
      : { $set: { ...values, archivedAt: new Date() } };
    const service = await Service.findByIdAndUpdate(id, update, { returnDocument: "after", runValidators: true });
    return service ? Response.json({ service: serviceResponse(service.toObject()) }) : Response.json({ error: "Service not found." }, { status: 404 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return Response.json({ error: "A service already uses that name." }, { status: 409 });
    return Response.json({ error: "Service could not be saved." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id || !mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid service." }, { status: 400 });
    await connectDb();
    const service = await Service.findById(id);
    if (!service) return Response.json({ error: "Service not found." }, { status: 404 });
    const hasHistory = Boolean(await Booking.exists({ $or: [{ "service.id": service._id }, { "items.id": service._id }] }) || await ServicePackage.exists({ serviceIds: service._id }));
    if (serviceRemovalAction(hasHistory) === "archive") {
      service.active = false; service.archivedAt = new Date(); await service.save();
      return Response.json({ service, archived: true });
    }
    const publicIds = [...new Set(normalizeServiceImages(service.toObject()).map((image) => image.publicId).filter((publicId) => cloudinaryPublicId(publicId)))];
    await service.deleteOne();
    const cleanupResults = await Promise.all(publicIds.map((publicId) => destroyCloudinaryImage(publicId).catch(() => false)));
    const warning = cleanupResults.some((cleaned) => !cleaned) ? "The service was deleted, but one or more Cloudinary images could not be removed." : "";
    return Response.json({ deleted: true, ...(warning ? { warning } : {}) });
  } catch { return Response.json({ error: "Service could not be removed." }, { status: 503 }); }
}
