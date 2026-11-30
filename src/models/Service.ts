import mongoose, { Schema } from "mongoose";
import { defaultCatalogueImage } from "@/lib/brand";

const serviceImageSchema = new Schema({
  url: { type: String, required: true },
  publicId: { type: String, default: "" },
  alt: { type: String, default: "", maxlength: 200 },
  isPrimary: { type: Boolean, default: false },
  displayOrder: { type: Number, min: 0, default: 0 },
}, { timestamps: false });

const serviceSchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
  description: { type: String, default: "", maxlength: 500 },
  fullDescription: { type: String, default: "", maxlength: 3000 },
  image: { type: String, default: defaultCatalogueImage },
  imagePublicId: { type: String, default: "" },
  images: { type: [serviceImageSchema], default: [] },
  priceLabel: { type: String, default: "" },
  price: { type: Number, min: 1 },
  priceConfirmed: { type: Boolean, default: false },
  minimumPrice: { type: Number, min: 0 },
  maximumPrice: { type: Number, min: 0 },
  classification: { type: String, enum: ["LASHES", "NAILS", "TOES", "GENERAL"], default: "GENERAL" },
  durationMinutes: { type: Number, min: 1, max: 720, select: false },
  durationConfirmed: { type: Boolean, select: false },
  category: { type: String, default: "Nail services", maxlength: 80 },
  displayOrder: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  archivedAt: Date,
}, { timestamps: true });

serviceSchema.index({ active: 1, displayOrder: 1, name: 1 });
export default mongoose.models.Service ?? mongoose.model("Service", serviceSchema);
