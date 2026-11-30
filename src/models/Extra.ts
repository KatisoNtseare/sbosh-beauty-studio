import mongoose, { Schema } from "mongoose";

const extraSchema = new Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 80 },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  nameNormalized: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 100 },
  description: { type: String, default: "", maxlength: 500 },
  unitPrice: { type: Number, required: true, min: 1 },
  method: { type: String, enum: ["PER_NAIL", "PER_DESIGN"], required: true },
  displayOrder: { type: Number, default: 0, min: 0, max: 10_000 },
  active: { type: Boolean, default: true },
  archivedAt: Date,
}, { timestamps: true });

extraSchema.index({ active: 1, displayOrder: 1, name: 1 });
export default mongoose.models.Extra ?? mongoose.model("Extra", extraSchema);
