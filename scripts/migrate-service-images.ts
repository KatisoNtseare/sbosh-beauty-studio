import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { cloudinarySignature } from "../src/lib/cloudinary";
import { defaultCatalogueImage } from "../src/lib/brand";
import { initialCatalogueExtras, initialCatalogueServices } from "../src/lib/catalogue-seed-data";
import Extra from "../src/models/Extra";
import Service from "../src/models/Service";

loadEnvConfig(process.cwd());

const folder = "sbosh-beauty-studio/services";
const sourceDir = path.join(process.cwd(), "public", "data", "services_images");
const sourceFiles = [
  "IMG-20261122-WA0014.jpg", "IMG-20261027-WA0010.jpg", "IMG-20261122-WA0015.jpg", "IMG-20261027-WA0005.jpg",
  "IMG-20261122-WA0011.jpg", "IMG-20261122-WA0012.jpg", "IMG-20261122-WA0009.jpg", "IMG-20261122-WA0008.jpg",
  "IMG-20261027-WA0008.jpg", "IMG-20261027-WA0003.jpg", "IMG-20261122-WA0013.jpg", "IMG-20261122-WA0010.jpg",
  "IMG-20261122-WA0007.jpg", "IMG-20261027-WA0024.jpg", "IMG-20261122-WA0016.jpg", "IMG-20261027-WA0004.jpg",
];

type Uploaded = { url: string; publicId: string };

function publicIdFor(filename: string) {
  return `${folder}/${path.parse(filename).name}`;
}

function isJpeg(bytes: Uint8Array) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}

async function existingCloudinaryAsset(publicId: string): Promise<Uploaded | null> {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) throw new Error("Cloudinary server credentials are not configured.");
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/resources/image/upload/${publicId.split("/").map(encodeURIComponent).join("/")}`, {
    headers: { authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cloudinary asset lookup failed for ${publicId}.`);
  const data = await response.json() as { secure_url?: string; public_id?: string };
  if (data.public_id !== publicId || typeof data.secure_url !== "string") throw new Error(`Cloudinary returned an invalid asset for ${publicId}.`);
  return { url: data.secure_url, publicId };
}

async function upload(filename: string, bytes: Uint8Array): Promise<{ result: Uploaded; reused: boolean }> {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) throw new Error("Cloudinary server credentials are not configured.");
  const publicId = publicIdFor(filename);
  const existing = await existingCloudinaryAsset(publicId);
  if (existing) return { result: existing, reused: true };
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = new FormData();
  body.set("file", new Blob([bytes.buffer as ArrayBuffer], { type: "image/jpeg" }), filename);
  body.set("public_id", publicId);
  body.set("asset_folder", folder);
  body.set("timestamp", timestamp);
  body.set("api_key", key);
  body.set("signature", cloudinarySignature({ asset_folder: folder, public_id: publicId, timestamp }));
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
    body,
  });
  if (!response.ok) throw new Error(`Cloudinary upload failed for ${filename} (${response.status}).`);
  const data = await response.json() as { secure_url?: string; public_id?: string };
  if (data.public_id !== publicId || typeof data.secure_url !== "string" || !data.secure_url.startsWith("https://res.cloudinary.com/")) throw new Error(`Cloudinary returned an invalid upload for ${filename}.`);
  return { result: { url: data.secure_url, publicId }, reused: false };
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI to the intended application database.");
  const validated = new Map<string, Uint8Array>();
  for (const filename of sourceFiles) {
    const bytes = new Uint8Array(await readFile(path.join(sourceDir, filename)));
    if (bytes.length < 4 || !isJpeg(bytes)) throw new Error(`Source image is missing or unreadable: ${filename}`);
    validated.set(filename, bytes);
  }

  const report = { validatedImages: sourceFiles.length, uploaded: [] as string[], reused: [] as string[], failed: [] as string[], folder, assignments: [] as Array<{ catalogue: string; images: string[] }>, unassigned: [] as string[] };
  const uploaded = new Map<string, Uploaded>();
  for (const filename of sourceFiles) {
    try {
      const result = await upload(filename, validated.get(filename)!);
      uploaded.set(filename, result.result);
      (result.reused ? report.reused : report.uploaded).push(filename);
    } catch (error) {
      report.failed.push(`${filename}: ${error instanceof Error ? error.message : "unknown upload error"}`);
    }
  }
  if (report.failed.length) {
    await writeFile(path.join(process.cwd(), "service-image-migration-report.json"), JSON.stringify(report, null, 2));
    throw new Error(`Image migration stopped with ${report.failed.length} failed upload(s). See service-image-migration-report.json.`);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const assigned = new Set<string>();
    for (const item of initialCatalogueServices) {
      const names = [item.name, ...(item.legacyNames ?? [])];
      const service = await Service.findOne({ name: { $in: names } });
      if (!service) throw new Error(`Catalogue service is missing: ${item.name}`);
      if (!item.images?.length) {
        if (typeof service.imagePublicId === "string" && service.imagePublicId.startsWith(`${folder}/`)) {
          service.set({ image: defaultCatalogueImage, imagePublicId: "", images: [{ url: defaultCatalogueImage, publicId: "", alt: item.name, isPrimary: true, displayOrder: 0 }] });
          await service.save();
        }
        continue;
      }
      const images = item.images.map((image, index) => {
        assigned.add(image.filename);
        const cloud = uploaded.get(image.filename)!;
        return { url: cloud.url, publicId: cloud.publicId, alt: image.alt, isPrimary: index === 0, displayOrder: index };
      });
      service.set({ images, image: images[0].url, imagePublicId: images[0].publicId });
      await service.save();
      report.assignments.push({ catalogue: `service:${item.name}`, images: item.images.map((image) => image.filename) });
    }
    for (const item of initialCatalogueExtras) {
      if (!item.images?.length) continue;
      const extra = await Extra.findOne({ key: item.key });
      if (!extra) throw new Error(`Catalogue extra is missing: ${item.name}`);
      const images = item.images.map((image, index) => {
        assigned.add(image.filename);
        const cloud = uploaded.get(image.filename)!;
        return { url: cloud.url, publicId: cloud.publicId, alt: image.alt, isPrimary: index === 0, displayOrder: index };
      });
      extra.set({ images, image: images[0].url });
      await extra.save();
      report.assignments.push({ catalogue: `extra:${item.name}`, images: item.images.map((image) => image.filename) });
    }
    report.unassigned = sourceFiles.filter((filename) => !assigned.has(filename));
    await writeFile(path.join(process.cwd(), "service-image-migration-report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Service image migration failed."); process.exitCode = 1; });
