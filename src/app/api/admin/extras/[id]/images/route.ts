import mongoose from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { validAdminSession } from "@/lib/admin-auth";
import { cloudinaryPublicId, destroyCloudinaryImage } from "@/lib/cloudinary";
import { ServiceImageUploadError, uploadServiceImageToCloudinary } from "@/lib/service-image-upload";
import Extra from "@/models/Extra";

type Context = { params: Promise<{ id: string }> };
type Image = { _id?: unknown; url: string; publicId?: string; alt?: string; isPrimary?: boolean; displayOrder?: number };

export async function POST(request: Request, { params }: Context) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  let uploaded: { url: string; publicId: string } | null = null;
  try {
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid extra." }, { status: 400 });
    await connectDb();
    const extra = await Extra.findById(id);
    if (!extra) return Response.json({ error: "Extra not found." }, { status: 404 });
    const current = (extra.images ?? []) as Image[];
    const gallery = current.filter((image) => !image.isPrimary);
    if (gallery.length >= 2) return Response.json({ error: "An extra can have one primary image and up to two gallery images." }, { status: 400 });
    uploaded = await uploadServiceImageToCloudinary((await request.formData()).get("file"));
    const hasPrimary = current.some((image) => image.isPrimary && image.publicId);
    const next = [...current.filter((image) => image.publicId), { url: uploaded.url, publicId: uploaded.publicId, alt: extra.name, isPrimary: !hasPrimary, displayOrder: hasPrimary ? gallery.length + 1 : 0 }];
    extra.set({ images: next, image: next.find((image) => image.isPrimary)?.url ?? uploaded.url });
    await extra.save();
    return Response.json({ extra: extra.toObject() }, { status: 201 });
  } catch (error) {
    const warning = uploaded && !(await destroyCloudinaryImage(uploaded.publicId).catch(() => false)) ? " The uploaded image may still remain in Cloudinary." : "";
    if (error instanceof ServiceImageUploadError) return Response.json({ error: error.message + warning }, { status: error.status });
    return Response.json({ error: "Extra image could not be uploaded." + warning }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    const imageId = new URL(request.url).searchParams.get("imageId");
    if (!mongoose.isValidObjectId(id) || !imageId) return Response.json({ error: "Invalid extra image." }, { status: 400 });
    await connectDb();
    const extra = await Extra.findById(id);
    if (!extra) return Response.json({ error: "Extra not found." }, { status: 404 });
    const images = (extra.images ?? []) as Image[];
    const removed = images.find((image) => String(image._id) === imageId || image.url === imageId);
    if (!removed) return Response.json({ error: "Extra image not found." }, { status: 404 });
    const remaining = images.filter((image) => image !== removed);
    const primary = remaining.find((image) => image.isPrimary) ?? remaining[0];
    const next = remaining.map((image, index) => ({ ...image, isPrimary: image === primary, displayOrder: image === primary ? 0 : index }));
    extra.set({ images: next, image: primary?.url ?? "" });
    await extra.save();
    const warning = removed.publicId && cloudinaryPublicId(removed.publicId) && !(await destroyCloudinaryImage(removed.publicId).catch(() => false)) ? " The Cloudinary asset could not be deleted." : "";
    return Response.json({ extra: extra.toObject(), ...(warning ? { warning } : {}) });
  } catch { return Response.json({ error: "Extra image could not be removed." }, { status: 503 }); }
}
