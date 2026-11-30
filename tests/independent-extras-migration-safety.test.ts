import { describe, expect, it } from "vitest";
import { independentExtrasMigrationMode } from "@/lib/independent-extras-migration-safety";

describe("independent extras migration execution safety", () => {
  it("defaults every target to a dry run", () => {
    expect(independentExtrasMigrationMode([], "mongodb+srv://cluster.example/db", undefined, undefined)).toBe("dry-run");
    expect(independentExtrasMigrationMode([], "mongodb://127.0.0.1:27018/test", "production", undefined)).toBe("dry-run");
  });

  it("requires explicit production confirmation for remote database writes", () => {
    const remoteUri = "mongodb+srv://cluster.example/db";
    expect(() => independentExtrasMigrationMode(["--apply"], remoteUri, undefined, undefined)).toThrow(/Nothing was changed/);
    expect(() => independentExtrasMigrationMode(["--apply"], remoteUri, undefined, "yes")).toThrow(/Nothing was changed/);
    expect(() => independentExtrasMigrationMode(["--apply", "--confirm-production"], remoteUri, undefined, undefined)).toThrow(/Nothing was changed/);
    expect(independentExtrasMigrationMode(["--apply", "--confirm-production"], remoteUri, undefined, "yes")).toBe("apply");
  });

  it("allows explicit local development writes without the production confirmation", () => {
    expect(independentExtrasMigrationMode(["--apply"], "mongodb://127.0.0.1:27018/test", "development", undefined)).toBe("apply");
  });

  it("requires the same confirmation in production even when the URI is loopback", () => {
    expect(() => independentExtrasMigrationMode(["--apply"], "mongodb://127.0.0.1/test", "production", "yes")).toThrow(/Nothing was changed/);
    expect(independentExtrasMigrationMode(["--apply", "--confirm-production"], "mongodb://127.0.0.1/test", "production", "yes")).toBe("apply");
  });

  it("rejects unknown and contradictory confirmation arguments", () => {
    expect(() => independentExtrasMigrationMode(["--force"], "mongodb://127.0.0.1/test", "development", undefined)).toThrow(/only --apply/);
    expect(() => independentExtrasMigrationMode(["--confirm-production"], "mongodb://127.0.0.1/test", "development", "yes")).toThrow(/requires --apply/);
  });
});
