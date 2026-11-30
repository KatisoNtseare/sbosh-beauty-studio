import mongoose from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { validAdminSession } from "@/lib/admin-auth";
import Booking from "@/models/Booking";
import Extra from "@/models/Extra";
import { validateExtraFields } from "@/lib/domain";

export async function GET() {
  if (!(await validAdminSession())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await connectDb();
    const extras = await Extra.find().sort({ displayOrder: 1, name: 1 }).lean();
    return Response.json({ extras });
  } catch {
    return Response.json({ error: "Could not load extras." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Check the extra details." }, { status: 400 });
    const values = validateExtraFields(body);
    if (!values) return Response.json({ error: "Enter a valid name, key, price (required when active), charging method and image gallery." }, { status: 400 });
    await connectDb();
    const duplicateName = await Extra.findOne({ nameNormalized: values.nameNormalized }).lean();
    if (duplicateName) return Response.json({ error: "An extra already uses that name." }, { status: 409 });
    const extra = await Extra.create(values);
    return Response.json({ extra: extra.toObject() }, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return Response.json({ error: "An extra already uses that key." }, { status: 409 });
    return Response.json({ error: "Extra could not be created." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.id !== "string" || !mongoose.isValidObjectId(body.id)) return Response.json({ error: "Invalid extra." }, { status: 400 });
    const values = validateExtraFields(body);
    if (!values) return Response.json({ error: "Enter a valid name, key, price (required when active), charging method and image gallery." }, { status: 400 });
    await connectDb();
    const duplicateName = await Extra.findOne({ _id: { $ne: body.id }, nameNormalized: values.nameNormalized }).lean();
    if (duplicateName) return Response.json({ error: "An extra already uses that name." }, { status: 409 });
    const $set = values.active ? values : { ...values, archivedAt: new Date() };
    const $unset = {
      ...(values.active ? { archivedAt: 1 } : {}),
      ...(values.unitPrice === undefined ? { unitPrice: 1 } : {}),
    };
    const update = { $set, ...(Object.keys($unset).length ? { $unset } : {}) };
    const extra = await Extra.findByIdAndUpdate(body.id, update, { returnDocument: "after", runValidators: true });
    return extra ? Response.json({ extra: extra.toObject() }) : Response.json({ error: "Extra not found." }, { status: 404 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return Response.json({ error: "An extra already uses that key." }, { status: 409 });
    return Response.json({ error: "Extra could not be saved." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  if (!(await validAdminSession(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id || !mongoose.isValidObjectId(id)) return Response.json({ error: "Invalid extra." }, { status: 400 });
    await connectDb();
    const extra = await Extra.findById(id);
    if (!extra) return Response.json({ error: "Extra not found." }, { status: 404 });
    if (await Booking.exists({ $or: [{ "extras.extraId": extra._id }, { "extras.key": extra.key }] })) {
      extra.active = false;
      extra.set("archivedAt", new Date());
      await extra.save();
      return Response.json({ extra: extra.toObject(), archived: true });
    }
    await extra.deleteOne();
    return Response.json({ deleted: true });
  } catch {
    return Response.json({ error: "Extra could not be removed." }, { status: 503 });
  }
}
