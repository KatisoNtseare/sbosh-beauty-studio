import { createHash, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sessionState = vi.hoisted(() => ({ value: "", queue: [] as string[] }));
const emailState = vi.hoisted(() => ({ sends: 0, messages: [] as { subject: string; text: string; html: string }[] }));
vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      sendMail: async (message: { subject: string; text: string; html: string }) => {
        emailState.sends += 1;
        emailState.messages.push(message);
        return { messageId: "integration-test-only" };
      },
    }),
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => {
    const value = sessionState.queue.shift() || sessionState.value;
    return name === "sbosh_admin" && value ? { value } : undefined;
  } }),
}));

import { connectDb } from "@/lib/mongodb";
import { createAdminSessionValue } from "@/lib/admin-auth";
import { reserveInterval } from "@/lib/reservations";
import Booking from "@/models/Booking";
import Availability from "@/models/Availability";
import RateLimit from "@/models/RateLimit";
import ReservationDay from "@/models/ReservationDay";
import Service from "@/models/Service";
import ServicePackage from "@/models/ServicePackage";
import Extra from "@/models/Extra";
import Counter from "@/models/Counter";
import { POST as submitBooking } from "@/app/api/bookings/route";
import { PATCH as updateBooking } from "@/app/api/admin/bookings/[id]/route";
import { POST as createService, PATCH as updateService } from "@/app/api/admin/services/route";
import { DELETE as removeServiceImage, POST as uploadServiceImage } from "@/app/api/admin/services/[id]/image/route";
import { DELETE as removeServiceGalleryImage, PATCH as updateServiceGallery, POST as uploadServiceGalleryImage } from "@/app/api/admin/services/[id]/images/route";
import { GET as getPublicServices } from "@/app/api/services/route";
import { GET as getAdminBookings } from "@/app/api/admin/bookings/route";
import { GET as getAdminAvailability, PUT as updateAvailability } from "@/app/api/admin/availability/route";
import { GET as getAdminServices } from "@/app/api/admin/services/route";
import { GET as getAdminPackages, POST as createPackage, PATCH as updatePackage, DELETE as deletePackage } from "@/app/api/admin/packages/route";
import { GET as getAdminExtras, POST as createExtra, PATCH as updateExtra, DELETE as deleteExtra } from "@/app/api/admin/extras/route";
import { GET as getCatalogue } from "@/app/api/services/route";
import { GET as getAvailability } from "@/app/api/availability/route";
import { inspectIndependentExtrasMigration, migrateIndependentExtras } from "@/lib/independent-extras-migration";
const cleanupBookingIds: mongoose.Types.ObjectId[] = [];
const cleanupServiceIds: mongoose.Types.ObjectId[] = [];
const cleanupPackageIds: mongoose.Types.ObjectId[] = [];
const cleanupExtraIds: mongoose.Types.ObjectId[] = [];
const testRunId = randomUUID();
const integrationLockId = new mongoose.Types.ObjectId("000000000000000000000001");
const reservationDates: string[] = [];
const rateLimitIds = new Set<string>();
let service: mongoose.HydratedDocument<InstanceType<typeof Service>>;
let pedicure: mongoose.HydratedDocument<InstanceType<typeof Service>>;
let repair: mongoose.HydratedDocument<InstanceType<typeof Service>>;
let packageFixture: mongoose.HydratedDocument<InstanceType<typeof ServicePackage>>;
let extraFixture: mongoose.HydratedDocument<InstanceType<typeof Extra>>;
let availabilityId: mongoose.Types.ObjectId;
let safeToCleanup = false;
let testLockAcquired = false;
let dayCounter = 1;
let ipCounter = 30;

function nextDate() {
  return `2099-02-${String(dayCounter++).padStart(2, "0")}`;
}

function bookingBody(date: string, time = "10:00") {
  return {
    name: "Integration Customer",
    phone: "081 317 9144",
    email: "customer@example.test",
    description: "A detailed integration test request",
    date,
    time,
    serviceId: service._id.toString(),
  };
}

async function postBooking(body: Record<string, unknown>, key: string) {
  const ip = `198.51.100.${ipCounter++}`;
  const window = Math.floor(Date.now() / 60_000);
  rateLimitIds.add(`public-booking:${window}:${createHash("sha256").update(ip).digest("hex")}`);
  const response = await submitBooking(new Request("http://localhost/api/bookings", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key, "x-forwarded-for": ip },
    body: JSON.stringify(body),
  }));
  const result = await response.json();
  if (result.reference) {
    const saved = await Booking.findOne({ reference: result.reference }).select("_id");
    if (saved) cleanupBookingIds.push(saved._id);
    if (typeof body.date === "string") reservationDates.push(body.date);
  }
  return { response, result };
}

async function createPending(date: string, time = "10:00") {
  reservationDates.push(date);
  const booking = await Booking.create({
    reference: `IT-${testRunId}-${randomUUID()}`,
    customer: { name: "Integration Customer", phone: "+27813179144", email: "customer@example.test" },
    service: { id: service._id, name: service.name },
    description: "Integration test booking",
    preferredDate: date,
    preferredTime: time,
    status: "PENDING",
    history: [{ status: "PENDING", at: new Date(), by: "integration-test" }],
  });
  cleanupBookingIds.push(booking._id);
  return booking;
}

async function adminAction(id: string, action: string, extra: Record<string, unknown> = {}) {
  return updateBooking(new Request(`http://localhost/api/admin/bookings/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...extra }),
  }), { params: Promise.resolve({ id }) });
}

beforeAll(async () => {
  process.env.ZOHO_SMTP_HOST = "smtp.integration.invalid";
  process.env.ZOHO_SMTP_USER = "integration@example.invalid";
  process.env.ZOHO_SMTP_PASS = "integration-test-only";
  process.env.CONTACT_RECEIVER = "admin@example.invalid";
  process.env.CLOUDINARY_CLOUD_NAME = "integration-cloud";
  process.env.CLOUDINARY_API_KEY = "integration-key";
  process.env.CLOUDINARY_API_SECRET = "integration-test-only";
  await connectDb();
  const database = mongoose.connection.db;
  if (!database) throw new Error("The isolated test database connection is unavailable.");
  try {
    await database.collection("sbosh_integration_locks").insertOne({ _id: integrationLockId, runId: testRunId, startedAt: new Date() });
    testLockAcquired = true;
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
    throw new Error("Another integration run is active or a prior run left a lock in the test database. No records were changed.");
  }
  sessionState.value = createAdminSessionValue();
  const counts = await Promise.all([
    Booking.countDocuments(), Service.countDocuments(), ServicePackage.countDocuments(), Extra.countDocuments(), Availability.countDocuments(), Counter.countDocuments(),
    ReservationDay.countDocuments(), RateLimit.countDocuments(),
  ]);
  if (counts.some((count) => count !== 0)) {
    throw new Error("The isolated test database must be empty before integration tests run; no records were deleted.");
  }
  safeToCleanup = true;
  await Promise.all([Booking, Service, ServicePackage, Extra, Availability, ReservationDay, RateLimit, Counter].map((model) => model.createIndexes()));

  service = await Service.create({ name: `Integration service ${testRunId}`, description: "Test", price: 190, priceConfirmed: true, active: true });
  pedicure = await Service.create({ name: `Integration pedicure ${testRunId}`, description: "Test pedicure", price: 110, priceConfirmed: true, active: true });
  repair = await Service.create({ name: `Integration repair ${testRunId}`, description: "Price to be confirmed", priceConfirmed: false, active: true });
  extraFixture = await Extra.create({ key: `integration-${testRunId.slice(0, 8)}`, name: `Integration Nail Art ${testRunId}`, nameNormalized: `integration nail art ${testRunId}`.toLowerCase(), unitPrice: 15, method: "PER_NAIL", active: true });
  packageFixture = await ServicePackage.create({ name: `Integration package ${testRunId}`, description: "Test pair", serviceIds: [service._id, pedicure._id], active: true });
  const weekly = Array.from({ length: 7 }, (_, weekday) => ({ weekday, enabled: true, periods: [{ open: "09:00", close: "17:30" }] }));
  const availability = await Availability.create({ weekly, exceptions: [], blockedDates: [], blockedPeriods: [], breaks: [], slotMinutes: 30, bufferMinutes: 0, timeZone: "Africa/Johannesburg" });
  availabilityId = availability._id;
});

afterAll(async () => {
  try {
    if (safeToCleanup) {
      if (cleanupBookingIds.length) await Booking.deleteMany({ _id: { $in: cleanupBookingIds } });
      if (cleanupServiceIds.length) await Service.deleteMany({ _id: { $in: cleanupServiceIds } });
      if (reservationDates.length) await ReservationDay.deleteMany({ date: { $in: [...new Set(reservationDates)] } });
      if (availabilityId) await Availability.deleteOne({ _id: availabilityId });
      if (packageFixture?._id) await ServicePackage.deleteOne({ _id: packageFixture._id });
      if (cleanupPackageIds.length) await ServicePackage.deleteMany({ _id: { $in: cleanupPackageIds } });
      if (cleanupExtraIds.length) await Extra.deleteMany({ _id: { $in: cleanupExtraIds } });
      if (extraFixture?._id) await Extra.deleteOne({ _id: extraFixture._id });
      if (repair?._id) await Service.deleteOne({ _id: repair._id });
      if (pedicure?._id) await Service.deleteOne({ _id: pedicure._id });
      if (service?._id) await Service.deleteOne({ _id: service._id });
      if (rateLimitIds.size) await RateLimit.deleteMany({ _id: { $in: [...rateLimitIds] } });
      await Counter.deleteOne({ _id: "booking-reference" });
    }
  } finally {
    sessionState.value = "";
    sessionState.queue = [];
    if (testLockAcquired) await mongoose.connection.db?.collection("sbosh_integration_locks").deleteOne({ _id: integrationLockId, runId: testRunId });
    await mongoose.disconnect();
  }
});

describe("MongoDB booking and reservation integration", () => {
  it("rejects unauthenticated access to administrative APIs", async () => {
    sessionState.value = "";
    try {
      const responses = await Promise.all([
        getAdminBookings(new Request("http://localhost/api/admin/bookings")),
        getAdminAvailability(),
        getAdminServices(),
        getAdminPackages(),
        getAdminExtras(),
      ]);
      expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
    } finally {
      sessionState.value = createAdminSessionValue();
    }
  });

  it("persists recurring schedule edits and reflects them in public appointment availability", async () => {
    sessionState.value = createAdminSessionValue();
    const original = await Availability.findById(availabilityId).lean();
    if (!original) throw new Error("Availability fixture is missing.");
    const updateWeekly = async (weekly: { weekday: number; enabled: boolean; periods: { open: string; close: string }[] }[]) => updateAvailability(new Request("http://localhost/api/admin/availability", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ weekly, blockedDates: [], blockedPeriods: [], breaks: [], slotMinutes: 30, bufferMinutes: 0 }),
    }));
    const monday = new Date("2099-03-01T12:00:00Z");
    while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1);
    const date = monday.toISOString().slice(0, 10);
    const changed = original.weekly.map((day: { weekday: number; enabled: boolean; periods: { open: string; close: string }[] }) => day.weekday === 1 ? { ...day, enabled: true, periods: [{ open: "10:00", close: "15:00" }] } : day);
    expect((await updateWeekly(changed)).status).toBe(200);
    expect((await Availability.findById(availabilityId).lean())?.weekly.find((day: { weekday: number }) => day.weekday === 1)).toMatchObject({ enabled: true, periods: [{ open: "10:00", close: "15:00" }] });
    const openSlots = await (await getAvailability(new Request(`http://localhost/api/availability?date=${date}&serviceId=${service.id}`))).json();
    expect(openSlots.times[0]).toBe("10:00");
    expect(openSlots.times).not.toContain("09:00");

    const disabled = changed.map((day: { weekday: number; enabled: boolean; periods: { open: string; close: string }[] }) => day.weekday === 1 ? { ...day, enabled: false } : day);
    expect((await updateWeekly(disabled)).status).toBe(200);
    const closedSlots = await (await getAvailability(new Request(`http://localhost/api/availability?date=${date}&serviceId=${service.id}`))).json();
    expect(closedSlots.times).toEqual([]);

    await updateWeekly(original.weekly.map((day: { weekday: number; enabled: boolean; periods: { open: string; close: string }[] }) => ({ weekday: day.weekday, enabled: day.enabled, periods: day.periods })));
  });

  it("replays an idempotent booking before rechecking later availability and rejects key reuse with different details", async () => {
    const date = nextDate();
    reservationDates.push(date);
    const key = `${testRunId}-retry-${randomUUID()}`;
    const body = { ...bookingBody(date), name: "<img src=x onerror=alert(1)> Client" };
    const sendsBefore = emailState.sends;
    const first = await postBooking(body, key);
    expect(first.response.status).toBe(201);
    expect(first.result.reference).toMatch(/^#SBS\d+$/);
    const submitted = await Booking.findOne({ reference: first.result.reference });
    expect(submitted?.notifications).toHaveLength(2);
    expect(submitted?.notifications.every((item: { status: string }) => item.status === "SENT")).toBe(true);
    expect(emailState.sends - sendsBefore).toBe(2);

    await Availability.updateOne({ _id: availabilityId }, { $push: { blockedPeriods: { date, start: "10:00", end: "11:00" } } });
    const retry = await postBooking(body, key);
    expect(retry.response.status).toBe(200);
    expect(retry.result.reference).toBe(first.result.reference);
    expect(emailState.sends - sendsBefore).toBe(2);

    const changed = await postBooking({ ...body, time: "11:00" }, key);
    expect(changed.response.status).toBe(409);
    expect(await ReservationDay.countDocuments({ date, "reservations.0": { $exists: true } })).toBe(1);
  });

  it("replays same-key retries and atomically rejects a second booking for the same slot", async () => {
    const date = nextDate();
    reservationDates.push(date);
    const body = bookingBody(date);
    const key = `${testRunId}-parallel-${randomUUID()}`;
    const sendsBefore = emailState.sends;
    const sameKey = await Promise.all(Array.from({ length: 6 }, () => postBooking(body, key)));
    expect(sameKey.filter(({ response }) => response.status === 201)).toHaveLength(1);
    expect(sameKey.every(({ response }) => [200, 201].includes(response.status))).toBe(true);
    expect(new Set(sameKey.map(({ result }) => result.reference)).size).toBe(1);
    expect(await Booking.countDocuments({ idempotencyKey: key })).toBe(1);
    const single = await Booking.findOne({ idempotencyKey: key });
    expect(single?.notifications).toHaveLength(2);
    expect(single?.notifications.every((item: { status: string }) => item.status === "SENT")).toBe(true);
    expect(emailState.sends - sendsBefore).toBe(2);

    const competingDate = nextDate();
    reservationDates.push(competingDate);
    const competingBody = bookingBody(competingDate);
    const keys = [`${testRunId}-distinct-a-${randomUUID()}`, `${testRunId}-distinct-b-${randomUUID()}`];
    const distinct = await Promise.all([postBooking(competingBody, keys[0]), postBooking(competingBody, keys[1])]);
    expect(distinct.map(({ response }) => response.status).sort()).toEqual([201, 409]);
    const pending = await Booking.find({ idempotencyKey: { $in: keys } });
    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe("PENDING");
    expect(await ReservationDay.countDocuments({ date: competingDate, "reservations.0": { $exists: true } })).toBe(1);
    expect((await adminAction(pending[0].id, "approve", { date: competingDate, time: "10:00" })).status).toBe(200);
    expect(await Booking.countDocuments({ _id: pending[0]._id, status: "APPROVED" })).toBe(1);
    expect(await ReservationDay.countDocuments({ date: competingDate, "reservations.0": { $exists: true } })).toBe(1);
  });

  it("records email delivery for booking submissions without exposing an invalid retry action", async () => {
    const date = nextDate();
    reservationDates.push(date);
    const key = `${testRunId}-email-fail-${randomUUID()}`;
    const body = bookingBody(date);
    const sendsBefore = emailState.sends;
    const first = await postBooking(body, key);
    expect(first.response.status).toBe(201);
    const booking = await Booking.findOne({ idempotencyKey: key });
    expect(booking?.status).toBe("PENDING");
    expect(booking?.notifications).toHaveLength(2);
    expect(booking?.notifications.every((item: { status: string }) => item.status === "SENT")).toBe(true);
    expect(emailState.sends - sendsBefore).toBe(2);

    const retry = await adminAction(String(booking?._id), "retry-email", { notificationId: new mongoose.Types.ObjectId().toString() });
    expect(retry.status).toBe(409);
    const replay = await postBooking(body, key);
    expect(replay.response.status).toBe(200);
    expect(await Booking.countDocuments({ idempotencyKey: key })).toBe(1);
    expect(emailState.sends - sendsBefore).toBe(2);
  });

  it("offers configured hours and books one service without any configured duration", async () => {
    const date = nextDate();
    reservationDates.push(date);

    const availability = await getAvailability(new Request(`http://localhost/api/availability?date=${date}&serviceId=${service.id}`));
    expect(availability.status).toBe(200);
    const availabilityBody = await availability.json();
    const times = availabilityBody.times as string[];
    expect(availabilityBody.error).toBeUndefined();
    expect(times[0]).toBe("09:00");
    expect(times).toContain("17:00");
    expect(times).not.toContain("17:30");

    const submitted = await postBooking({ ...bookingBody(date), time: "09:00" }, `${testRunId}-duration-fallback-${randomUUID()}`);
    expect(submitted.response.status).toBe(201);
    const booking = await Booking.findOne({ reference: submitted.result.reference });
    expect(booking).toMatchObject({ status: "PENDING", reservationDurationMinutes: 30 });
    expect((await adminAction(booking!.id, "approve", { date, time: "09:00" })).status).toBe(200);
    expect(await Booking.findById(booking!._id)).toMatchObject({ confirmedDate: date, confirmedStart: "09:00", confirmedEnd: "09:30" });
  });

  it("reserves one availability block for multi-service selections without adding time for extras", async () => {
    const allowedDate = nextDate();
    const items = (count: number) => Array.from({ length: count }, () => ({ serviceId: service.id }));
    const extras = [{ extraId: extraFixture.id, quantity: 2 }];
    const available = await getAvailability(new Request(`http://localhost/api/availability?date=${allowedDate}&items=${encodeURIComponent(JSON.stringify(items(4)))}&extras=${encodeURIComponent(JSON.stringify(extras))}`));
    expect(available.status).toBe(200);
    expect((await available.json()).times).toContain("09:00");
    const allowed = await postBooking({ ...bookingBody(allowedDate), serviceId: undefined, items: items(4), extras }, `${testRunId}-two-hours-${randomUUID()}`);
    expect(allowed.response.status).toBe(201);
    const allowedBooking = await Booking.findOne({ reference: allowed.result.reference });
    expect(allowedBooking).toMatchObject({ reservationDurationMinutes: 30 });
    expect(allowedBooking?.extras).toHaveLength(1);
    expect(allowedBooking?.extras[0]).toMatchObject({ extraId: extraFixture._id, quantity: 2, subtotal: 30 });
    expect((await adminAction(allowedBooking!.id, "approve", { date: allowedDate, time: "10:00" })).status).toBe(200);
    expect(await Booking.findById(allowedBooking!._id)).toMatchObject({ confirmedEnd: "10:30" });

    const rejectedDate = nextDate();
    const multiServiceAvailability = await getAvailability(new Request(`http://localhost/api/availability?date=${rejectedDate}&items=${encodeURIComponent(JSON.stringify(items(5)))}`));
    expect(multiServiceAvailability.status).toBe(200);
    expect((await multiServiceAvailability.json()).times).toContain("09:00");
    const multiServiceBooking = await postBooking({ ...bookingBody(rejectedDate), serviceId: undefined, items: items(5) }, `${testRunId}-five-services-${randomUUID()}`);
    expect(multiServiceBooking.response.status).toBe(201);
    expect(await Booking.findOne({ reference: multiServiceBooking.result.reference })).toMatchObject({ reservationDurationMinutes: 30 });

    const legacyDate = nextDate();
    reservationDates.push(legacyDate);
    const tooLongPackageSnapshot = { isPackage: true, components: Array.from({ length: 5 }, (_, index) => ({ id: service._id, name: `Legacy component ${index + 1}`, price: 190 })) };
    const pendingLegacy = await Booking.create({ reference: `IT-${testRunId}-${randomUUID()}`, customer: { name: "Legacy Customer", phone: "0813179144" }, service: { id: packageFixture._id, name: "Legacy package", ...tooLongPackageSnapshot, durationMinutes: 600 }, reservationDurationMinutes: 600, preferredDate: legacyDate, preferredTime: "10:00", status: "PENDING" });
    cleanupBookingIds.push(pendingLegacy._id);
    expect((await adminAction(pendingLegacy.id, "approve", { date: legacyDate, time: "10:00" })).status).toBe(200);
    expect(await Booking.findById(pendingLegacy._id)).toMatchObject({ reservationDurationMinutes: 600, confirmedEnd: "10:30" });
    const approvedLegacy = await Booking.create({ reference: `IT-${testRunId}-${randomUUID()}`, customer: { name: "Legacy Customer", phone: "0813179144" }, service: { id: packageFixture._id, name: "Legacy package", ...tooLongPackageSnapshot, durationMinutes: 600 }, reservationDurationMinutes: 600, preferredDate: legacyDate, preferredTime: "10:00", confirmedDate: legacyDate, confirmedStart: "10:00", confirmedEnd: "20:00", status: "APPROVED" });
    cleanupBookingIds.push(approvedLegacy._id);
    const newDate = nextDate();
    reservationDates.push(newDate);
    expect((await adminAction(approvedLegacy.id, "reschedule", { date: newDate, time: "10:00" })).status).toBe(200);
    expect(await Booking.findById(approvedLegacy._id)).toMatchObject({ reservationDurationMinutes: 600, confirmedDate: newDate, confirmedEnd: "10:30" });
  });

  it("uses atomic database updates for overlapping, adjacent and buffered intervals", async () => {
    const date = nextDate();
    reservationDates.push(date);
    const ids = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());
    const overlapping = await Promise.all([
      reserveInterval(date, ids[0], 600, 660),
      reserveInterval(date, ids[1], 630, 690),
    ]);
    expect(overlapping.filter(Boolean)).toHaveLength(1);

    const adjacent = await Promise.all([
      reserveInterval(date, ids[2], 720, 780),
      reserveInterval(date, ids[3], 780, 840),
    ]);
    expect(adjacent).toEqual([true, true]);

    const bufferedDate = nextDate();
    reservationDates.push(bufferedDate);
    await Availability.updateOne({ _id: availabilityId }, { $set: { bufferMinutes: 10 } });
    expect(await reserveInterval(bufferedDate, ids[4], 600, 660, 10)).toBe(true);
    expect(await reserveInterval(bufferedDate, new mongoose.Types.ObjectId(), 660, 720, 10)).toBe(false);
    await Availability.updateOne({ _id: availabilityId }, { $set: { bufferMinutes: 0 } });
  });

  it("preserves reservation lifecycle through rejection, cancellation, rescheduling and completion", async () => {
    const rejected = await createPending(nextDate());
    const rejection = await adminAction(rejected.id, "reject", { reason: "Please choose another time." });
    expect(rejection.status).toBe(200);
    expect((await Booking.findById(rejected.id))?.notifications).toMatchObject([{ type: "CUSTOMER_REJECTED", status: "SENT" }]);
    expect(await ReservationDay.findOne({ date: rejected.preferredDate })).toBeNull();

    const cancelled = await createPending(nextDate());
    const approval = await adminAction(cancelled.id, "approve", { date: cancelled.preferredDate, time: "10:00" });
    expect(approval.status).toBe(200);
    expect((await Booking.findById(cancelled.id))?.notifications).toMatchObject([{ type: "CUSTOMER_APPROVED", status: "SENT" }]);
    expect(await ReservationDay.countDocuments({ date: cancelled.preferredDate, "reservations.0": { $exists: true } })).toBe(1);
    expect((await adminAction(cancelled.id, "cancel")).status).toBe(200);
    expect(await ReservationDay.countDocuments({ date: cancelled.preferredDate, "reservations.0": { $exists: true } })).toBe(0);

    const moved = await createPending(nextDate());
    const newDate = nextDate();
    reservationDates.push(newDate);
    expect((await adminAction(moved.id, "approve", { date: moved.preferredDate, time: "10:00" })).status).toBe(200);
    expect((await adminAction(moved.id, "reschedule", { date: newDate, time: "12:00" })).status).toBe(200);
    expect(await ReservationDay.countDocuments({ date: moved.preferredDate, "reservations.0": { $exists: true } })).toBe(0);
    expect(await ReservationDay.countDocuments({ date: newDate, "reservations.0": { $exists: true } })).toBe(1);

    const completed = await createPending(nextDate());
    expect((await adminAction(completed.id, "approve", { date: completed.preferredDate, time: "10:00" })).status).toBe(200);
    expect((await adminAction(completed.id, "complete")).status).toBe(200);
    expect((await Booking.findById(completed.id))?.status).toBe("COMPLETED");
    expect(await ReservationDay.countDocuments({ date: completed.preferredDate, "reservations.0": { $exists: true } })).toBe(0);
    expect(await reserveInterval(completed.preferredDate, new mongoose.Types.ObjectId(), 600, 660)).toBe(true);
  });

  it("calculates service prices on the server and preserves the submitted snapshot", async () => {
    const messagesBefore = emailState.messages.length;
    const result = await postBooking({ ...bookingBody(nextDate()), extras: [{ extraId: extraFixture.id, quantity: 2 }], totalPrice: 1 }, `${testRunId}-price-${randomUUID()}`);
    expect(result.response.status).toBe(201);
    const booking = await Booking.findOne({ reference: result.result.reference });
    expect(booking).toMatchObject({ totalPrice: 220, priceNeedsConfirmation: false });
    expect(booking?.extras).toMatchObject([{ extraId: extraFixture._id, name: extraFixture.name, method: "PER_NAIL", quantity: 2, unitPrice: 15, subtotal: 30 }]);
    const storedBooking = await Booking.collection.findOne({ _id: booking?._id });
    expect(storedBooking?.extras?.[0]).not.toHaveProperty("componentId");
    expect(storedBooking?.extras?.[0]).not.toHaveProperty("componentName");
    const emailMessages = emailState.messages.slice(messagesBefore);
    expect(emailMessages).toHaveLength(2);
    expect(emailMessages.every(({ text, html }) => text.includes("Extras:") && text.includes(`${extraFixture.name}: 2 nails × R15 = R30`) && html.includes(extraFixture.name))).toBe(true);
    await Service.updateOne({ _id: service._id }, { $set: { price: 500 } });
    expect((await Booking.findById(booking?._id))?.totalPrice).toBe(220);
    await Service.updateOne({ _id: service._id }, { $set: { price: 190 } });
  });

  it("calculates package prices from current components and snapshots package selections", async () => {
    sessionState.value = createAdminSessionValue();
    const catalogue = await (await getCatalogue()).json();
    const item = catalogue.packages.find((entry: { _id: string }) => entry._id === packageFixture.id);
    expect(item).toMatchObject({ price: 300, priceConfirmed: true });
    const result = await postBooking({ ...bookingBody(nextDate()), serviceId: undefined, packageId: packageFixture.id, extras: [{ extraId: extraFixture.id, quantity: 2 }], totalPrice: 0 }, `${testRunId}-package-${randomUUID()}`);
    expect(result.response.status).toBe(201);
    const booking = await Booking.findOne({ reference: result.result.reference });
    expect(booking).toMatchObject({ totalPrice: 330, priceNeedsConfirmation: false, reservationDurationMinutes: 30, service: { isPackage: true, name: packageFixture.name } });
    expect(booking?.service.components).toHaveLength(2);
    expect(booking?.extras[0].subtotal).toBe(30);
    await Service.updateOne({ _id: pedicure._id }, { $set: { price: 125 } });
    const updatedCatalogue = await (await getCatalogue()).json();
    expect(updatedCatalogue.packages.find((entry: { _id: string }) => entry._id === packageFixture.id).price).toBe(315);
    expect((await Booking.findById(booking?._id))?.totalPrice).toBe(330);
    await Service.updateOne({ _id: pedicure._id }, { $set: { price: 110 } });
  });

  it("prices multiple cart items together and snapshots each selected service", async () => {
    const result = await postBooking({
      ...bookingBody(nextDate()),
      serviceId: undefined,
      items: [
        { serviceId: service.id },
        { serviceId: pedicure.id },
      ],
      extras: [{ extraId: extraFixture.id, quantity: 2 }],
      totalPrice: 1,
    }, `${testRunId}-cart-${randomUUID()}`);
    expect(result.response.status).toBe(201);
    const booking = await Booking.findOne({ reference: result.result.reference });
    expect(booking).toMatchObject({ totalPrice: 330, priceNeedsConfirmation: false, reservationDurationMinutes: 30 });
    expect(booking?.items).toMatchObject([{ name: service.name, price: 190 }, { name: pedicure.name, price: 110 }]);
    expect(booking?.extras).toMatchObject([{ name: extraFixture.name, quantity: 2, subtotal: 30, extraId: extraFixture._id }]);
  });

  it("creates, updates, deactivates and safely archives independent extras", async () => {
    sessionState.value = createAdminSessionValue();
    const key = `custom-${testRunId.slice(0, 8)}`;
    const unpricedKey = `unpriced-${testRunId.slice(0, 8)}`;
    const unpricedResponse = await createExtra(new Request("http://localhost/api/admin/extras", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: unpricedKey, name: `Unpriced Extra ${testRunId}`, method: "PER_DESIGN", active: false }),
    }));
    expect(unpricedResponse.status).toBe(201);
    const unpriced = (await unpricedResponse.json()).extra;
    cleanupExtraIds.push(new mongoose.Types.ObjectId(unpriced._id));
    expect(unpriced).toMatchObject({ active: false, key: unpricedKey });
    expect(unpriced.unitPrice).toBeUndefined();
    expect((await createExtra(new Request("http://localhost/api/admin/extras", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: `invalid-${testRunId.slice(0, 8)}`, name: `Invalid Active Extra ${testRunId}`, method: "PER_DESIGN" }),
    }))).status).toBe(400);

    const invalidImage = await createExtra(new Request("http://localhost/api/admin/extras", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        key: `badimage-${testRunId.slice(0, 8)}`,
        name: `Invalid Image Extra ${testRunId}`,
        unitPrice: 1,
        method: "PER_NAIL",
        images: [{ url: "/data/services_images/not-a-real-image.jpg", alt: "missing", isPrimary: true, displayOrder: 0 }],
      }),
    }));
    expect(invalidImage.status).toBe(400);

    const createdResponse = await createExtra(new Request("http://localhost/api/admin/extras", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, name: `Custom Extra ${testRunId}`, unitPrice: 12, method: "PER_DESIGN", displayOrder: 20 }),
    }));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).extra;
    cleanupExtraIds.push(new mongoose.Types.ObjectId(created._id));
    expect(created).toMatchObject({ key, unitPrice: 12, method: "PER_DESIGN", active: true });

    const duplicate = await createExtra(new Request("http://localhost/api/admin/extras", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, name: `Duplicate ${testRunId}`, unitPrice: 2, method: "PER_NAIL" }),
    }));
    expect(duplicate.status).toBe(409);

    const updatedResponse = await updateExtra(new Request("http://localhost/api/admin/extras", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: created._id, key, name: `Custom Extra ${testRunId}`, unitPrice: 18, method: "PER_DESIGN", displayOrder: 10, active: true }),
    }));
    expect((await updatedResponse.json()).extra).toMatchObject({ unitPrice: 18, displayOrder: 10 });
    expect((await updateExtra(new Request("http://localhost/api/admin/extras", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "invalid-id", key, name: `Custom Extra ${testRunId}`, unitPrice: 18, method: "PER_DESIGN" }),
    }))).status).toBe(400);

    const booking = await postBooking({ ...bookingBody(nextDate()), extras: [{ extraId: created._id, quantity: 2 }] }, `${testRunId}-custom-extra-${randomUUID()}`);
    expect(booking.response.status).toBe(201);
    expect(booking.result.totalPrice).toBe(226);

    const deactivated = await updateExtra(new Request("http://localhost/api/admin/extras", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: created._id, key, name: `Custom Extra ${testRunId}`, unitPrice: 18, method: "PER_DESIGN", displayOrder: 10, active: false }),
    }));
    expect((await deactivated.json()).extra.active).toBe(false);
    const publicCatalogue = await (await getPublicServices()).json();
    expect(publicCatalogue.extras.some((extra: { _id: string }) => extra._id === created._id)).toBe(false);

    const unavailable = await postBooking({ ...bookingBody(nextDate()), extras: [{ extraId: created._id, quantity: 1 }] }, `${testRunId}-inactive-extra-${randomUUID()}`);
    expect(unavailable.response.status).toBe(400);
    const invalidQuantity = await postBooking({ ...bookingBody(nextDate()), extras: [{ extraId: created._id, quantity: 11 }] }, `${testRunId}-invalid-extra-quantity-${randomUUID()}`);
    expect(invalidQuantity.response.status).toBe(400);
    const invalidExtra = await postBooking({ ...bookingBody(nextDate()), extras: [{ extraId: new mongoose.Types.ObjectId().toString(), quantity: 1 }] }, `${testRunId}-invalid-extra-id-${randomUUID()}`);
    expect(invalidExtra.response.status).toBe(400);

    const removed = await deleteExtra(new Request(`http://localhost/api/admin/extras?id=${created._id}`, { method: "DELETE" }));
    expect((await removed.json())).toMatchObject({ archived: true, extra: { active: false } });
  });

  it("flags an unconfirmed service price and requires customer confirmation before approval", async () => {
    const request = await postBooking({ ...bookingBody(nextDate()), serviceId: repair.id }, `${testRunId}-unconfirmed-${randomUUID()}`);
    expect(request.response.status).toBe(201);
    const booking = await Booking.findOne({ reference: request.result.reference });
    expect(booking).toMatchObject({ totalPrice: null, priceNeedsConfirmation: true });
    expect((await adminAction(booking!.id, "approve", { date: booking!.preferredDate, time: booking!.preferredTime })).status).toBe(409);
    const approved = await adminAction(booking!.id, "approve", { date: booking!.preferredDate, time: booking!.preferredTime, confirmedPrice: 85, priceConfirmedWithCustomer: true });
    expect(approved.status).toBe(200);
    expect(await Booking.findById(booking!._id)).toMatchObject({ totalPrice: 85, priceNeedsConfirmation: false });

    const availability = await getAvailability(new Request(`http://localhost/api/availability?date=${nextDate()}&serviceId=${repair.id}`));
    expect(availability.status).toBe(200);
    expect((await availability.json()).times).toContain("09:00");
  });

  it("does not create setup templates when the public catalogue is viewed", async () => {
    sessionState.value = createAdminSessionValue();
    const [publicResponse] = await Promise.all([getCatalogue()]);
    expect(publicResponse.status).toBe(200);
    expect(await Service.countDocuments({ category: "Setup placeholder" })).toBe(0);
  });

  it("archives and reactivates a service while public listings only return active services", async () => {
    const historicalCount = await Booking.countDocuments({ "service.id": service._id });
    const body = { _id: service.id, name: service.name, description: service.description, fullDescription: "", category: "Nail services", priceLabel: "", minimumPrice: "", maximumPrice: "", displayOrder: "0", active: false };
    const archivedResponse = await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(archivedResponse.status).toBe(200);
    const archived = await Service.findById(service.id).lean();
    expect(archived?.active).toBe(false);
    expect(archived?.archivedAt).toBeInstanceOf(Date);
    expect(await Booking.countDocuments({ "service.id": service._id })).toBe(historicalCount);
    const hidden = await (await getPublicServices()).json();
    expect(hidden.services.some((item: { _id: string }) => item._id === service.id)).toBe(false);
    expect(hidden.services.some((item: { _id: string }) => item._id === service.id)).toBe(false);

    const restoredResponse = await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, active: true }) }));
    expect(restoredResponse.status).toBe(200);
    const restored = await Service.findById(service.id).lean();
    expect(restored?.active).toBe(true);
    expect(restored?.archivedAt).toBeUndefined();
    const visible = await (await getPublicServices()).json();
    expect(visible.services.some((item: { _id: string }) => item._id === service.id)).toBe(true);
  });

  it("creates a service through the admin API and updates that same record using _id", async () => {
    sessionState.value = createAdminSessionValue();
    const name = `API service ${testRunId}`;
    const createdResponse = await createService(new Request("http://localhost/api/admin/services", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, category: "Nail care", description: "Initial description", price: 80, priceConfirmed: true, displayOrder: 11 }) }));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).service;
    const serviceId = created._id as string;
    cleanupServiceIds.push(new mongoose.Types.ObjectId(serviceId));
    expect(created).not.toHaveProperty("durationMinutes");
    expect(created.images).toHaveLength(1);
    expect(created.images[0]).toMatchObject({ isPrimary: true, displayOrder: 0 });
    const updatedResponse = await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ _id: serviceId, name, category: "Nail care", description: "Updated description", price: 95, priceConfirmed: true, displayOrder: 12, active: true }) }));
    expect(updatedResponse.status).toBe(200);
    expect((await updatedResponse.json()).service._id).toBe(serviceId);
    expect(await Service.findById(serviceId)).toMatchObject({ name, description: "Updated description", price: 95, displayOrder: 12 });
    const idUpdateResponse = await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: serviceId, name, category: "Nail care", description: "Updated using id", price: 95, priceConfirmed: true, displayOrder: 12, active: true }) }));
    expect(idUpdateResponse.status).toBe(200);
    expect(await Service.findById(serviceId)).toMatchObject({ description: "Updated using id" });
    expect((await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, category: "Nail care" }) }))).status).toBe(400);
    expect((await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "invalid", name, category: "Nail care" }) }))).status).toBe(400);
    sessionState.value = "";
    expect((await updateService(new Request("http://localhost/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: serviceId, name, category: "Nail care" }) }))).status).toBe(401);
    sessionState.value = createAdminSessionValue();
    expect((await createService(new Request("http://localhost/api/admin/services", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, category: "Nail care" }) }))).status).toBe(409);
  });

  it("uses the authoritative image response and leaves stored state unchanged when Cloudinary fails", async () => {
    sessionState.value = createAdminSessionValue();
    const uploadRequest = () => {
      const form = new FormData();
      form.set("file", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "test.jpg", { type: "image/jpeg" }));
      return new Request(`http://localhost/api/admin/services/${service.id}/image`, { method: "POST", body: form });
    };
    const cloudinaryRequest = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/image/destroy")) return Response.json({ result: "not found" });
      const body = init?.body;
      const publicId = body instanceof FormData ? String(body.get("public_id")) : "";
      return Response.json({
        secure_url: `https://res.cloudinary.com/integration-cloud/image/upload/${publicId}`,
        public_id: publicId,
      });
    });

    try {
      const success = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      expect(success.status).toBe(200);
      const saved = (await success.json()).service;
      expect(saved).toMatchObject({ _id: service.id, imagePublicId: expect.stringMatching(/^SboshsNailStudio\/Services\//) });
      expect((await Service.findById(service._id))?.image).toBe(saved.image);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(1);

      cloudinaryRequest.mockClear();
      cloudinaryRequest.mockImplementationOnce(async () => new Response("Cloudinary failure", { status: 500 }));
      const failed = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      expect(failed.status).toBe(502);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(2);
      expect((await Service.findById(service._id))?.image).toBe(saved.image);

      cloudinaryRequest.mockClear();
      cloudinaryRequest.mockImplementationOnce(async (_input, init) => {
        const publicId = String((init?.body as FormData).get("public_id"));
        return Response.json({ secure_url: "https://invalid.example/upload", public_id: publicId });
      }).mockImplementationOnce(async () => Response.json({ result: "error" }));
      const invalid = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      expect(invalid.status).toBe(502);
      expect((await invalid.json()).error).toMatch(/could not be verified.*may still remain/);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(2);
      expect(String(cloudinaryRequest.mock.calls[1][0])).toContain("/image/destroy");
      expect((await Service.findById(service._id))?.image).toBe(saved.image);

      cloudinaryRequest.mockClear();
      cloudinaryRequest.mockImplementationOnce(async () => Response.json(null)).mockImplementationOnce(async () => Response.json({ result: "ok" }));
      const invalidShape = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      expect(invalidShape.status).toBe(502);
      expect((await invalidShape.json()).error).toMatch(/uploaded image could not be verified/);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(2);
      expect(String(cloudinaryRequest.mock.calls[1][0])).toContain("/image/destroy");
      expect((await Service.findById(service._id))?.image).toBe(saved.image);

      cloudinaryRequest.mockClear();
      const mismatchedPublicId = "SboshsNailStudio/Services/00000000-0000-0000-0000-000000000002";
      cloudinaryRequest.mockImplementationOnce(async (_input, init) => {
        const publicId = String((init?.body as FormData).get("public_id"));
        return Response.json({ secure_url: `https://res.cloudinary.com/integration-cloud/image/upload/${publicId}`, public_id: mismatchedPublicId });
      });
      const wrongPublicId = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      expect(wrongPublicId.status).toBe(502);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(2);
      expect(String(cloudinaryRequest.mock.calls[1][0])).toContain("/image/destroy");
      expect((cloudinaryRequest.mock.calls[1][1]?.body as FormData).get("public_id")).toBe((cloudinaryRequest.mock.calls[0][1]?.body as FormData).get("public_id"));

      cloudinaryRequest.mockClear();
      cloudinaryRequest.mockImplementationOnce(async (_input, init) => {
        const publicId = String((init?.body as FormData).get("public_id"));
        return Response.json({ secure_url: `https://res.cloudinary.com/integration-cloud/image/upload/${publicId}`, public_id: publicId });
      }).mockImplementationOnce(async () => Response.json({ result: "ok" }));
      const saveFailure = vi.spyOn(Service.prototype, "save").mockRejectedValueOnce(new Error("Database write failed."));
      const failedSave = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      saveFailure.mockRestore();
      expect(failedSave.status).toBe(503);
      expect((await failedSave.json()).error).toMatch(/Image could not be uploaded/);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(2);
      expect(String(cloudinaryRequest.mock.calls[1][0])).toContain("/image/destroy");
      expect((await Service.findById(service._id))?.image).toBe(saved.image);

      const previousPrimaryId = saved.imagePublicId as string;
      cloudinaryRequest.mockClear();
      cloudinaryRequest.mockImplementation(async (input, init) => {
        if (String(input).endsWith("/image/destroy")) {
          return Response.json({ result: "error" });
        }
        const publicId = String((init?.body as FormData).get("public_id"));
        return Response.json({ secure_url: `https://res.cloudinary.com/integration-cloud/image/upload/${publicId}`, public_id: publicId });
      });
      const replacement = await uploadServiceImage(uploadRequest(), { params: Promise.resolve({ id: service.id }) });
      expect(replacement.status).toBe(200);
      const replacementData = (await replacement.json()).service;
      expect(replacementData.images).toHaveLength(2);
      expect(replacementData.images.some((image: { publicId: string }) => image.publicId === previousPrimaryId)).toBe(true);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(1);

      cloudinaryRequest.mockClear();
      cloudinaryRequest.mockResolvedValueOnce(Response.json({ result: "ok" }));
      const removed = await removeServiceImage(new Request(`http://localhost/api/admin/services/${service.id}/image`, { method: "DELETE" }), { params: Promise.resolve({ id: service.id }) });
      expect(removed.status).toBe(200);
      const removedResult = await removed.json();
      expect(removedResult.service.imagePublicId).toBe(previousPrimaryId);
      expect(removedResult.service.images.filter((image: { isPrimary: boolean }) => image.isPrimary)).toHaveLength(1);
      expect((await Service.findById(service._id))?.imagePublicId).toBe(previousPrimaryId);
    } finally {
      cloudinaryRequest.mockRestore();
    }
  });

  it("manages independent service gallery images and returns primary-first public data", async () => {
    sessionState.value = createAdminSessionValue();
    const galleryService = await Service.create({ name: `Gallery service ${testRunId}`, category: "Nail care" });
    cleanupServiceIds.push(galleryService._id);
    const legacyService = await Service.create({
      name: `Legacy image service ${testRunId}`,
      category: "Nail care",
      image: "https://res.cloudinary.com/integration-cloud/image/upload/legacy.jpg",
      imagePublicId: "legacy-service-image",
    });
    cleanupServiceIds.push(legacyService._id);
    await Service.updateOne({ _id: legacyService._id }, { $unset: { images: 1 } });

    let cleanupResult = "ok";
    const cloudinaryRequest = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/image/destroy")) {
        const form = init?.body;
        const publicId = form instanceof FormData ? String(form.get("public_id")) : "";
        const serviceAfterRemoval = await Service.findById(galleryService._id).lean();
        const stillExists = Array.isArray(serviceAfterRemoval?.images) && serviceAfterRemoval.images.some((image: { publicId: string }) => image.publicId === publicId);
        expect(stillExists).toBe(false);
        return Response.json({ result: cleanupResult });
      }
      const form = init?.body;
      const publicId = form instanceof FormData ? String(form.get("public_id")) : "";
      return Response.json({
        secure_url: `https://res.cloudinary.com/integration-cloud/image/upload/${publicId}`,
        public_id: publicId,
      });
    });

    const makeUploadRequest = (name: string) => {
      const form = new FormData();
      form.set("file", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], name, { type: "image/jpeg" }));
      return new Request(`http://localhost/api/admin/services/${galleryService.id}/images`, { method: "POST", body: form });
    };
    const upload = (name: string) => uploadServiceGalleryImage(makeUploadRequest(name), { params: Promise.resolve({ id: galleryService.id }) });
    const updateOrder = (body: Record<string, unknown>) => updateServiceGallery(new Request(`http://localhost/api/admin/services/${galleryService.id}/images`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }), { params: Promise.resolve({ id: galleryService.id }) });

    try {
      const saveFailure = vi.spyOn(Service.prototype, "save").mockRejectedValueOnce(new Error("Database write failed."));
      const failedSave = await upload("failed-database-save.jpg");
      saveFailure.mockRestore();
      expect(failedSave.status).toBe(503);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(2);
      expect(String(cloudinaryRequest.mock.calls[1][0])).toContain("/image/destroy");

      cloudinaryRequest.mockClear();
      const firstUpload = await upload("first.jpg");
      expect(firstUpload.status).toBe(201);
      const firstService = (await firstUpload.json()).service;
      expect(firstService.images).toHaveLength(1);
      expect(firstService.images[0].isPrimary).toBe(true);
      const firstPrimaryId = firstService.images[0].id;

      await upload("second.jpg");
      const thirdService = (await (await upload("third.jpg")).json()).service;
      const galleryIds = thirdService.images.filter((image: { isPrimary: boolean }) => !image.isPrimary).map((image: { id: string }) => image.id);
      expect(thirdService.images).toHaveLength(3);
      expect(thirdService.images.filter((image: { isPrimary: boolean }) => image.isPrimary)).toHaveLength(1);
      const uploadCountAtLimit = cloudinaryRequest.mock.calls.length;
      expect((await upload("fourth.jpg")).status).toBe(400);
      expect(cloudinaryRequest).toHaveBeenCalledTimes(uploadCountAtLimit);

      const invalidOrder = await updateOrder({ action: "order", images: galleryIds.map((id: string) => ({ id, displayOrder: 1 })) });
      expect(invalidOrder.status).toBe(400);

      const orderedResponse = await updateOrder({ action: "order", images: [
        { id: galleryIds[0], displayOrder: 2 },
        { id: galleryIds[1], displayOrder: 1 },
      ] });
      expect(orderedResponse.status).toBe(200);
      const orderedService = (await orderedResponse.json()).service;
      expect(orderedService.images.filter((image: { isPrimary: boolean }) => !image.isPrimary).map((image: { id: string }) => image.id)).toEqual([galleryIds[1], galleryIds[0]]);

      const promotedResponse = await updateOrder({ action: "promote", imageId: galleryIds[0] });
      expect(promotedResponse.status).toBe(200);
      const promoted = (await promotedResponse.json()).service;
      expect(promoted.images.find((image: { isPrimary: boolean }) => image.isPrimary).id).toBe(galleryIds[0]);
      expect(promoted.images.some((image: { id: string }) => image.id === firstPrimaryId)).toBe(true);
      expect(promoted.images.filter((image: { isPrimary: boolean }) => image.isPrimary)).toHaveLength(1);

      const publicCatalogue = await (await getPublicServices()).json();
      const publicGalleryService = publicCatalogue.services.find((item: { _id: string }) => item._id === galleryService.id);
      expect(publicGalleryService.image).toBe(promoted.image);
      expect(publicGalleryService.images.map((image: { id: string }) => image.id)).toEqual(promoted.images.map((image: { id: string }) => image.id));
      expect(publicGalleryService.images[0]).toMatchObject({ isPrimary: true, displayOrder: 0 });
      const publicLegacyService = publicCatalogue.services.find((item: { _id: string }) => item._id === legacyService.id);
      expect(publicLegacyService.image).toBe("https://res.cloudinary.com/integration-cloud/image/upload/legacy.jpg");
      expect(publicLegacyService.images).toHaveLength(1);
      expect(publicLegacyService.images[0]).toMatchObject({ isPrimary: true, displayOrder: 0 });

      const extraId = promoted.images.find((image: { id: string; isPrimary: boolean }) => !image.isPrimary && image.id !== firstPrimaryId).id;
      cleanupResult = "error";
      const removeExtra = await removeServiceGalleryImage(new Request(`http://localhost/api/admin/services/${galleryService.id}/images?imageId=${extraId}`, { method: "DELETE" }), { params: Promise.resolve({ id: galleryService.id }) });
      expect(removeExtra.status).toBe(200);
      const removeExtraData = await removeExtra.json();
      expect(removeExtraData.service.images.some((image: { id: string }) => image.id === extraId)).toBe(false);
      expect(removeExtraData.warning).toMatch(/Cloudinary asset could not be deleted/);

      const promotedImageId = promoted.images.find((image: { isPrimary: boolean }) => image.isPrimary).id;
      cleanupResult = "ok";
      const removePrimary = await removeServiceGalleryImage(new Request(`http://localhost/api/admin/services/${galleryService.id}/images?imageId=${promotedImageId}`, { method: "DELETE" }), { params: Promise.resolve({ id: galleryService.id }) });
      expect(removePrimary.status).toBe(200);
      const afterRemoval = (await removePrimary.json()).service;
      expect(afterRemoval.images.find((image: { isPrimary: boolean }) => image.isPrimary).id).toBe(firstPrimaryId);
      expect(afterRemoval.images.filter((image: { isPrimary: boolean }) => image.isPrimary)).toHaveLength(1);
    } finally {
      cloudinaryRequest.mockRestore();
    }
  });

  it("updates packages, validates identifiers and compositions, and archives packages with booking history", async () => {
    sessionState.value = createAdminSessionValue();
    const createdResponse = await createPackage(new Request("http://localhost/api/admin/packages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: `API-created package ${testRunId}`, description: "Created through admin API", serviceIds: [service.id, pedicure.id], displayOrder: 25, active: true }),
    }));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).package;
    cleanupPackageIds.push(new mongoose.Types.ObjectId(created._id));
    expect(created).toMatchObject({ name: `API-created package ${testRunId}`, description: "Created through admin API", displayOrder: 25, active: true });
    const deletedResponse = await deletePackage(new Request(`http://localhost/api/admin/packages?id=${created._id}`, { method: "DELETE" }));
    expect(deletedResponse.status).toBe(200);
    expect(await deletedResponse.json()).toMatchObject({ deleted: true });

    const patch = (body: Record<string, unknown>) => updatePackage(new Request("http://localhost/api/admin/packages", {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }));
    const updated = await patch({
      id: packageFixture.id,
      name: `Edited package ${testRunId}`,
      description: "Edited package description",
      serviceIds: [service.id, pedicure.id],

      displayOrder: 35,
      active: true,
    });
    expect(updated.status).toBe(200);
    expect((await updated.json()).package).toMatchObject({
      name: `Edited package ${testRunId}`,
      description: "Edited package description",

      displayOrder: 35,
      active: true,
    });
    expect((await ServicePackage.findById(packageFixture._id))?.serviceIds.map(String)).toEqual([service.id, pedicure.id]);

    expect((await patch({ id: "not-an-object-id", name: "Invalid", serviceIds: [service.id, pedicure.id] })).status).toBe(400);
    expect((await patch({ id: packageFixture.id, name: "Duplicate composition", serviceIds: [service.id, service.id] })).status).toBe(400);

    sessionState.value = "";
    expect((await patch({ id: packageFixture.id, name: "Unauthorized", serviceIds: [service.id, pedicure.id] })).status).toBe(401);
    sessionState.value = createAdminSessionValue();

    const deactivated = await patch({ id: packageFixture.id, name: `Edited package ${testRunId}`, description: "Edited package description", serviceIds: [service.id, pedicure.id], displayOrder: 35, active: false });
    expect(deactivated.status).toBe(200);
    expect((await deactivated.json()).package.active).toBe(false);
    const reactivated = await patch({ id: packageFixture.id, name: `Edited package ${testRunId}`, description: "Edited package description", serviceIds: [service.id, pedicure.id], displayOrder: 35, active: true });
    expect(reactivated.status).toBe(200);
    expect((await reactivated.json()).package.active).toBe(true);

    const historical = await Booking.create({
      reference: `IT-${testRunId}-${randomUUID()}`,
      customer: { name: "Historical Customer", phone: "+27813179144", email: "customer@example.test" },
      service: { id: packageFixture._id, name: `Edited package ${testRunId}`, isPackage: true, components: [{ id: service._id, name: service.name, price: 190 }, { id: pedicure._id, name: pedicure.name, price: 110 }], price: 300 },
      description: "Historical package booking", preferredDate: "2099-03-01", preferredTime: "10:00", totalPrice: 300, status: "COMPLETED",
    });
    cleanupBookingIds.push(historical._id);
    const removed = await deletePackage(new Request(`http://localhost/api/admin/packages?id=${packageFixture.id}`, { method: "DELETE" }));
    expect(removed.status).toBe(200);
    expect((await removed.json()).archived).toBe(true);
    expect((await ServicePackage.findById(packageFixture._id))?.active).toBe(false);
    expect((await Booking.findById(historical._id))?.service).toMatchObject({ id: packageFixture._id, name: `Edited package ${testRunId}`, price: 300 });
  });

  it("migrates duplicate legacy extras idempotently and retains conflicting service data", async () => {
    const database = mongoose.connection.db;
    if (!database) throw new Error("The isolated test database connection is unavailable.");
    const name = `Legacy Migration Extra ${testRunId}`;
    const definition = { key: "legacy-migration-extra", name, unitPrice: 17, method: "PER_NAIL" };
    await Promise.all([
      Service.collection.updateOne({ _id: service._id }, { $set: { extras: [definition] } }),
      Service.collection.updateOne({ _id: pedicure._id }, { $set: { extras: [{ ...definition, key: "legacy-migration-extra-alt" }] } }),
    ]);
    const bookingCount = await Booking.countDocuments();

    const dryRun = await inspectIndependentExtrasMigration(database);
    expect(dryRun).toMatchObject({ extrasToCreate: [expect.objectContaining({ name, unitPrice: 17, method: "PER_NAIL" })], duplicateDefinitionsToMerge: 1, serviceRecordsToUpdate: 2, conflicts: [] });
    expect(await Extra.findOne({ nameNormalized: name.toLowerCase() })).toBeNull();
    expect((await Service.collection.findOne({ _id: service._id }))?.extras).toBeDefined();

    const firstRun = await migrateIndependentExtras(database);
    expect(firstRun).toMatchObject({ independentExtrasCreated: 1, duplicateDefinitionsMerged: 1, servicesUpdated: 2, historicalBookingsChanged: 0 });
    const migrated = await Extra.findOne({ nameNormalized: name.toLowerCase() }).lean();
    expect(migrated).toMatchObject({ name, unitPrice: 17, method: "PER_NAIL", active: true });
    cleanupExtraIds.push(new mongoose.Types.ObjectId(String(migrated?._id)));
    expect((await Service.collection.findOne({ _id: service._id }))?.extras).toBeUndefined();
    expect((await Service.collection.findOne({ _id: pedicure._id }))?.extras).toBeUndefined();
    expect(await Booking.countDocuments()).toBe(bookingCount);

    const secondRun = await migrateIndependentExtras(database);
    expect(secondRun).toMatchObject({ independentExtrasCreated: 0, duplicateDefinitionsMerged: 0, servicesUpdated: 0, historicalBookingsChanged: 0 });

    await Service.collection.updateOne({ _id: service._id }, { $set: { extras: [{ key: extraFixture.key, name: extraFixture.name, unitPrice: extraFixture.unitPrice, method: extraFixture.method }] } });
    const existingPlan = await inspectIndependentExtrasMigration(database);
    expect(existingPlan).toMatchObject({ extrasToCreate: [], conflicts: [] });
    expect(await migrateIndependentExtras(database)).toMatchObject({ independentExtrasCreated: 0, servicesUpdated: 1 });
    expect(await Extra.countDocuments({ key: extraFixture.key })).toBe(1);

    const conflictingName = `Legacy Conflict Extra ${testRunId}`;
    const conflictingDefinitions = [
      { key: "legacy-conflict-a", name: conflictingName, unitPrice: 20, method: "PER_DESIGN" },
      { key: "legacy-conflict-b", name: conflictingName, unitPrice: 25, method: "PER_DESIGN" },
    ];
    await Promise.all([
      Service.collection.updateOne({ _id: service._id }, { $set: { extras: [conflictingDefinitions[0]] } }),
      Service.collection.updateOne({ _id: repair._id }, { $set: { extras: [conflictingDefinitions[1]] } }),
    ]);
    const priceConflict = await inspectIndependentExtrasMigration(database);
    expect(priceConflict.conflicts).toHaveLength(1);
    await expect(migrateIndependentExtras(database)).rejects.toThrow(/Conflicting legacy definitions/);
    expect(await Extra.findOne({ name: conflictingName })).toBeNull();
    expect((await Service.collection.findOne({ _id: service._id }))?.extras).toEqual([conflictingDefinitions[0]]);
    expect((await Service.collection.findOne({ _id: repair._id }))?.extras).toEqual([conflictingDefinitions[1]]);

    const methodConflictName = `Legacy Method Conflict ${testRunId}`;
    await Promise.all([
      Service.collection.updateOne({ _id: service._id }, { $set: { extras: [{ key: "method-conflict-a", name: methodConflictName, unitPrice: 30, method: "PER_DESIGN" }] } }),
      Service.collection.updateOne({ _id: repair._id }, { $set: { extras: [{ key: "method-conflict-b", name: methodConflictName, unitPrice: 30, method: "PER_NAIL" }] } }),
    ]);
    expect((await inspectIndependentExtrasMigration(database)).conflicts).toHaveLength(1);
    await expect(migrateIndependentExtras(database)).rejects.toThrow(/Conflicting legacy definitions/);
    expect((await Service.collection.findOne({ _id: service._id }))?.extras).toHaveLength(1);
    expect((await Service.collection.findOne({ _id: repair._id }))?.extras).toHaveLength(1);
  });
});
