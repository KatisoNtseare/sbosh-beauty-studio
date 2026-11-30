import { randomUUID } from "node:crypto";
import { cloudinaryConfigured, cloudinaryPublicId, cloudinarySignature, destroyCloudinaryImage } from "@/lib/cloudinary";

const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export class ServiceImageUploadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ServiceImageUploadError";
  }
}

function hasValidSignature(bytes: Uint8Array, mime: string) {
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  if (mime === "image/webp") return String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return false;
}

async function cleanupUploadedImage(publicId: string) {
  return destroyCloudinaryImage(publicId).catch(() => false);
}

function cleanupFailure(cleaned: boolean) {
  return cleaned ? "" : " The uploaded image may still remain in Cloudinary.";
}

export async function uploadServiceImageToCloudinary(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES || !IMAGE_TYPES.has(file.type)) {
    throw new ServiceImageUploadError("Choose a JPG, PNG, or WebP image up to 5 MB.", 400);
  }
  if (!cloudinaryConfigured()) {
    throw new ServiceImageUploadError("Image uploads are not configured. Add the Cloudinary server credentials.", 503);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasValidSignature(bytes, file.type)) {
    throw new ServiceImageUploadError("This file is not a valid JPG, PNG, or WebP image.", 400);
  }

  const cloud = process.env.CLOUDINARY_CLOUD_NAME!;
  const key = process.env.CLOUDINARY_API_KEY!;
  const secret = process.env.CLOUDINARY_API_SECRET!;
  const folder = "sbosh-beauty-studio/services";
  const publicId = `${folder}/${randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = new FormData();
  body.set("file", new Blob([bytes], { type: file.type }), file.name.replace(/[\r\n"\\]/g, "_").slice(0, 100));
  body.set("asset_folder", folder);
  body.set("public_id", publicId);
  body.set("timestamp", timestamp);
  body.set("api_key", key);
  body.set("signature", cloudinarySignature({ asset_folder: folder, public_id: publicId, timestamp }));

  let response: Response;
  try {
    response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
      body,
    });
  } catch {
    const cleaned = await cleanupUploadedImage(publicId);
    throw new ServiceImageUploadError(`Cloudinary could not accept this image.${cleanupFailure(cleaned)}`, 502);
  }

  if (!response.ok) {
    const cleaned = await cleanupUploadedImage(publicId);
    throw new ServiceImageUploadError(`Cloudinary could not accept this image.${cleanupFailure(cleaned)}`, 502);
  }

  let uploaded: unknown;
  try {
    uploaded = await response.json();
  } catch {
    const cleaned = await cleanupUploadedImage(publicId);
    throw new ServiceImageUploadError(`The uploaded image could not be verified.${cleanupFailure(cleaned)}`, 502);
  }

  if (!uploaded || typeof uploaded !== "object" || Array.isArray(uploaded)) {
    const cleaned = await cleanupUploadedImage(publicId);
    throw new ServiceImageUploadError(`The uploaded image could not be verified.${cleanupFailure(cleaned)}`, 502);
  }
  const { secure_url, public_id } = uploaded as { secure_url?: unknown; public_id?: unknown };
  let validUrl = false;
  try {
    const url = new URL(typeof secure_url === "string" ? secure_url : "");
    validUrl = url.protocol === "https:"
      && url.hostname === "res.cloudinary.com"
      && !url.port
      && !url.username
      && !url.password
      && url.pathname.startsWith(`/${cloud}/image/upload/`);
  } catch {
    validUrl = false;
  }
  if (typeof secure_url !== "string" || !validUrl || public_id !== publicId || !cloudinaryPublicId(public_id)) {
    const cleaned = await cleanupUploadedImage(publicId);
    throw new ServiceImageUploadError(`The uploaded image could not be verified.${cleanupFailure(cleaned)}`, 502);
  }

  return { url: secure_url, publicId };
}
