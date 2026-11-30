import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import mongoose, { Types } from "mongoose";
import { defaultCatalogueImage } from "../src/lib/brand";
import { catalogueSeedMode } from "../src/lib/catalogue-seed-safety";
import { isLocalCatalogueImagePath } from "../src/lib/catalogue-image-paths";
import { initialCatalogueExtras, initialCataloguePackages, initialCatalogueServices } from "../src/lib/catalogue-seed-data";
import { classifyService } from "../src/lib/domain";
import Extra from "../src/models/Extra";
import Service from "../src/models/Service";
import ServicePackage from "../src/models/ServicePackage";

loadEnvConfig(process.cwd());

type ExistingService = { _id: Types.ObjectId; name: string; category?: string; active?: boolean; displayOrder?: number };
type ExistingExtra = { _id: Types.ObjectId; key: string; nameNormalized: string };
type ServicePlan = {
  item: (typeof initialCatalogueServices)[number];
  action: "insert" | "update" | "configure-placeholder" | "preserve";
  existing?: ExistingService;
  displayOrder: number;
};
type ExtraPlan = {
  item: (typeof initialCatalogueExtras)[number];
  action: "insert" | "update";
  existing?: ExistingExtra;
  displayOrder: number;
};

function localImagePath(filename: string) {
  const url = `/data/services_images/${filename}`;
  if (!isLocalCatalogueImagePath(url) || !existsSync(path.join(process.cwd(), "public", url.slice(1)))) {
    throw new Error(`Catalogue image is missing or has an invalid path: ${filename}`);
  }
  return url;
}

function serviceImages(item: (typeof initialCatalogueServices)[number]) {
  const supplied = (item.images ?? []).map((image) => ({ url: localImagePath(image.filename), alt: image.alt }));
  if (supplied.length > 3) throw new Error(`${item.name} exceeds the three-image gallery limit.`);
  const images = supplied.length
    ? supplied
    : [{ url: defaultCatalogueImage, alt: item.name }];
  return images.map((image, index) => ({
    ...image,
    publicId: "",
    isPrimary: index === 0,
    displayOrder: index,
  }));
}

function serviceFields(item: (typeof initialCatalogueServices)[number], displayOrder: number, existing?: ExistingService) {
  const shouldSetImages = Boolean(item.images?.length) || !existing;
  const images = shouldSetImages ? serviceImages(item) : undefined;
  return {
    name: item.name,
    category: item.category,
    description: item.description,
    fullDescription: item.fullDescription ?? "",
    ...(typeof item.price === "number" ? { price: item.price } : {}),
    priceLabel: "",
    priceConfirmed: typeof item.price === "number",
    classification: classifyService(item.category, item.name),
    ...(images ? { image: images[0].url, imagePublicId: "", images } : {}),
    displayOrder,
    active: true,
  };
}

async function buildServicePlan() {
  const names = initialCatalogueServices.flatMap((item) => [item.name, ...(item.legacyNames ?? [])]);
  const records = await Service.find({ name: { $in: names } }).select("_id name category active displayOrder").lean() as ExistingService[];
  return initialCatalogueServices.map((item, index): ServicePlan => {
    const matches = records.filter((record) => record.name === item.name || item.legacyNames?.includes(record.name));
    if (matches.length > 1) throw new Error(`Multiple existing services match ${item.name}; resolve the name conflict before seeding. Nothing has been changed.`);
    const existing = matches[0];
    const action = item.managed
      ? existing ? "update" : "insert"
      : !existing ? "insert"
        : existing.category === "Setup placeholder" && existing.active === false ? "configure-placeholder"
          : "preserve";
    return { item, action, existing, displayOrder: existing?.displayOrder ?? index * 10 };
  });
}

async function buildExtraPlan() {
  const keys = initialCatalogueExtras.map((item) => item.key);
  const names = initialCatalogueExtras.map((item) => item.name.toLowerCase());
  const records = await Extra.find({ $or: [{ key: { $in: keys } }, { nameNormalized: { $in: names } }] }).select("_id key nameNormalized").lean() as ExistingExtra[];
  return initialCatalogueExtras.map((item, index): ExtraPlan => {
    const matches = [...new Set(records.filter((record) => record.key === item.key || record.nameNormalized === item.name.toLowerCase()))];
    if (matches.length > 1) throw new Error(`Multiple existing extras match ${item.name}; resolve the name conflict before seeding. Nothing has been changed.`);
    return { item, action: matches[0] ? "update" : "insert", existing: matches[0], displayOrder: index * 10 };
  });
}

async function applyServicePlan(plans: ServicePlan[]) {
  for (const plan of plans) {
    if (plan.action === "preserve") continue;
    const fields = serviceFields(plan.item, plan.displayOrder, plan.existing);
    if (plan.action === "insert") {
      await Service.create(fields);
      continue;
    }
    if (!plan.existing) throw new Error(`The existing ${plan.item.name} record disappeared. No service update was applied for this item.`);
    const $unset = {
      archivedAt: 1,
      minimumPrice: 1,
      maximumPrice: 1,
      ...(typeof plan.item.price === "number" ? {} : { price: 1 }),
    };
    await Service.updateOne({ _id: plan.existing._id }, { $set: fields, $unset }, { runValidators: true });
  }
}

async function applyExtraPlan(plans: ExtraPlan[]) {
  for (const plan of plans) {
    const item = plan.item;
    const images = (item.images ?? []).map((image, index) => ({
      url: localImagePath(image.filename),
      alt: image.alt,
      isPrimary: index === 0,
      displayOrder: index,
    }));
    const primaryImage = images.find((image) => image.isPrimary)?.url ?? defaultCatalogueImage;
    const $set = {
      key: item.key,
      name: item.name,
      nameNormalized: item.name.toLowerCase(),
      description: item.description,
      fullDescription: item.fullDescription,
      method: item.method,
      displayOrder: plan.displayOrder,
      active: item.active,
      ...((images.length || !plan.existing) ? { image: primaryImage, images } : {}),
      ...(typeof item.unitPrice === "number" ? { unitPrice: item.unitPrice } : {}),
    };
    const $unset = {
      ...(typeof item.unitPrice === "number" ? {} : { unitPrice: 1 }),
      ...(item.active ? { archivedAt: 1 } : {}),
    };
    const update = { $set, ...(Object.keys($unset).length ? { $unset } : {}) };
    if (plan.existing) {
      await Extra.updateOne({ _id: plan.existing._id }, update, { runValidators: true });
    } else {
      await Extra.updateOne({ key: item.key }, update, { upsert: true, runValidators: true });
    }
  }
}

async function applyPackagePlan() {
  const serviceNames = initialCatalogueServices.map((item) => item.name);
  const savedServices = await Service.find({ name: { $in: serviceNames } }).select("_id name").lean();
  const byName = new Map(savedServices.map((service) => [service.name, service._id]));
  const existingPackages = await ServicePackage.find({ name: { $in: initialCataloguePackages.map((item) => item.name) } }).select("name").lean();
  const existingPackageNames = new Set(existingPackages.map((item) => item.name));
  let createdPackages = 0;
  for (const [index, item] of initialCataloguePackages.entries()) {
    const serviceIds = item.serviceNames.map((name) => byName.get(name));
    if (serviceIds.some((id) => !id)) throw new Error(`Package component is missing for ${item.name}.`);
    const validServiceIds = serviceIds.filter((id): id is Types.ObjectId => id instanceof Types.ObjectId);
    if (existingPackageNames.has(item.name)) continue;
    const result = await ServicePackage.updateOne({ name: item.name }, { $setOnInsert: {
      name: item.name,
      serviceIds: validServiceIds,
      description: "A paired manicure and pedicure, priced at the combined service total.",
      active: true,
      displayOrder: index * 10,
      image: defaultCatalogueImage,
    } }, { upsert: true });
    createdPackages += result.upsertedCount;
  }
  return createdPackages;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI to the intended application database before seeding the catalogue.");
  const mode = catalogueSeedMode(
    process.argv.slice(2),
    uri,
    process.env.NODE_ENV,
    process.env.CONFIRM_PRODUCTION_CATALOGUE_SEED,
  );
  initialCatalogueServices.forEach(serviceImages);
  initialCatalogueExtras.forEach((item) => item.images?.forEach((image) => localImagePath(image.filename)));

  await mongoose.connect(uri);
  try {
    const [servicePlan, extraPlan] = await Promise.all([buildServicePlan(), buildExtraPlan()]);
    const packageNames = initialCataloguePackages.map((item) => item.name);
    const existingPackages = await ServicePackage.find({ name: { $in: packageNames } }).select("name").lean();
    const existingPackageNames = new Set(existingPackages.map((item) => item.name));
    const report = {
      mode,
      services: {
        toCreate: servicePlan.filter((item) => item.action === "insert").map((item) => item.item.name),
        toUpdate: servicePlan.filter((item) => item.action === "update").map((item) => item.item.name),
        placeholdersToConfigure: servicePlan.filter((item) => item.action === "configure-placeholder").map((item) => item.item.name),
        preserved: servicePlan.filter((item) => item.action === "preserve").map((item) => item.item.name),
      },
      extras: {
        toCreate: extraPlan.filter((item) => item.action === "insert").map((item) => item.item.name),
        toUpdate: extraPlan.filter((item) => item.action === "update").map((item) => item.item.name),
        inactiveUnpriced: extraPlan.filter((item) => item.item.active === false && item.item.unitPrice === undefined).map((item) => item.item.name),
      },
      packagesToCreate: packageNames.filter((name) => !existingPackageNames.has(name)),
      packagesPreserved: packageNames.filter((name) => existingPackageNames.has(name)),
    };
    console.log(JSON.stringify(report, null, 2));
    if (mode === "dry-run") {
      console.log("Dry run only. No database records were changed. Pass --apply to apply this plan.");
      return;
    }
    await applyServicePlan(servicePlan);
    await applyExtraPlan(extraPlan);
    const createdPackages = await applyPackagePlan();
    console.log(`Catalogue seed applied: ${servicePlan.filter((item) => item.action === "insert").length} service(s) inserted, ${servicePlan.filter((item) => item.action === "update" || item.action === "configure-placeholder").length} service(s) updated, ${extraPlan.length} extra(s) synchronized, and ${createdPackages} package(s) inserted. Existing package records and booking snapshots were preserved.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Catalogue seed failed.");
  process.exitCode = 1;
});
