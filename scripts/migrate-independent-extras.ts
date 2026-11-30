import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { inspectIndependentExtrasMigration, migrateIndependentExtras } from "../src/lib/independent-extras-migration";
import { independentExtrasMigrationMode } from "../src/lib/independent-extras-migration-safety";

loadEnvConfig(process.cwd());

async function migrate() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI to the intended application database before migrating extras.");
  const mode = independentExtrasMigrationMode(process.argv.slice(2), uri, process.env.NODE_ENV, process.env.CONFIRM_PRODUCTION_EXTRA_MIGRATION);
  await mongoose.connect(uri);
  try {
    const database = mongoose.connection.db;
    if (!database) throw new Error("The MongoDB connection is not available.");
    if (mode === "dry-run") {
      const plan = await inspectIndependentExtrasMigration(database);
      console.log(JSON.stringify({
        mode,
        existingExtras: plan.existingExtras,
        extrasToCreate: plan.extrasToCreate.length,
        duplicateDefinitionsToMerge: plan.duplicateDefinitionsToMerge,
        serviceRecordsToUpdate: plan.serviceRecordsToUpdate,
        conflictsDetected: plan.conflicts.length,
        conflicts: plan.conflicts,
      }, null, 2));
      return;
    }

    console.log(JSON.stringify({ mode, ...(await migrateIndependentExtras(database)) }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch((error: unknown) => {
  console.error("Independent extras migration failed.", error instanceof Error ? error.message : "Unknown migration error.");
  process.exitCode = 1;
});
