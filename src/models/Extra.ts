import mongoose, { Schema } from "mongoose";
import { defaultCatalogueImage } from "@/lib/brand";

const extraImageSchema = new Schema({
  url: { type: String, required: true },
  publicId: { type: String, default: "", maxlength: 255 },
  alt: { type: String, default: "", maxlength: 200 },
  isPrimary: { type: Boolean, default: false },
  displayOrder: { type: Number, min: 0, default: 0 },
}, { timestamps: false });

const extraSchema = new Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 80 },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  nameNormalized: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 100 },
  description: { type: String, default: "", maxlength: 500 },
  fullDescription: { type: String, default: "", maxlength: 3000 },
  image: { type: String, default: defaultCatalogueImage },
  images: { type: [extraImageSchema], default: [] },
  unitPrice: { type: Number, min: 1 },
  method: { type: String, enum: ["PER_NAIL", "PER_DESIGN"], required: true },
  displayOrder: { type: Number, default: 0, min: 0, max: 10_000 },
  active: { type: Boolean, default: true },
  archivedAt: Date,
}, { timestamps: true });

extraSchema.index({ active: 1, displayOrder: 1, name: 1 });
export default mongoose.models.Extra ?? mongoose.model("Extra", extraSchema);
