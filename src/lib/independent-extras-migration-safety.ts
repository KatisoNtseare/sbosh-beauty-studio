export type MigrationMode = "dry-run" | "apply";

const localMongoUri = /^mongodb:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?]|$)/i;

export function independentExtrasMigrationMode(
  args: string[],
  uri: string,
  nodeEnv: string | undefined,
  productionConfirmation: string | undefined,
): MigrationMode {
  const allowedArgs = new Set(["--apply", "--confirm-production"]);
  if (args.some((arg) => !allowedArgs.has(arg)) || new Set(args).size !== args.length) {
    throw new Error("Use only --apply and --confirm-production.");
  }

  const apply = args.includes("--apply");
  const confirmedProduction = args.includes("--confirm-production");
  if (confirmedProduction && !apply) throw new Error("--confirm-production requires --apply.");

  const requiresProductionConfirmation = nodeEnv === "production" || !localMongoUri.test(uri);
  if (apply && requiresProductionConfirmation && (!confirmedProduction || productionConfirmation !== "yes")) {
    throw new Error("Remote database targets and NODE_ENV=production require --confirm-production and CONFIRM_PRODUCTION_EXTRA_MIGRATION=yes. Nothing was changed.");
  }

  return apply ? "apply" : "dry-run";
}
