import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { migrateIndependentExtras } from "../src/lib/independent-extras-migration";

loadEnvConfig(process.cwd());

async function migrate() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI to the intended application database before migrating extras.");
  if (process.env.NODE_ENV === "production" && process.env.CONFIRM_PRODUCTION_EXTRA_MIGRATION !== "yes") {
    throw new Error("Production extras migration requires CONFIRM_PRODUCTION_EXTRA_MIGRATION=yes after a verified database backup.");
  }
  await mongoose.connect(uri);
  try {
    const database = mongoose.connection.db;
    if (!database) throw new Error("The MongoDB connection is not available.");
    console.log(JSON.stringify(await migrateIndependentExtras(database), null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch((error: unknown) => {
  console.error("Independent extras migration failed.", error instanceof Error ? error.message : "Unknown migration error.");
  process.exitCode = 1;
});
