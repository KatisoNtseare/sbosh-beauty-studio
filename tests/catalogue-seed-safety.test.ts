import { describe, expect, it } from "vitest";
import { catalogueSeedMode } from "@/lib/catalogue-seed-safety";

describe("catalogue seed safety", () => {
  it("defaults to a dry run and allows explicit local application", () => {
    expect(catalogueSeedMode([], "mongodb://127.0.0.1:27017/sbosh_test", "development", undefined)).toBe("dry-run");
    expect(catalogueSeedMode(["--apply"], "mongodb://localhost:27017/sbosh_test", "development", undefined)).toBe("apply");
  });

  it("requires explicit confirmation before applying to remote or production databases", () => {
    expect(() => catalogueSeedMode(["--apply"], "mongodb+srv://cluster.example/sbosh", "development", undefined)).toThrow(/Nothing was changed/);
    expect(catalogueSeedMode(["--apply", "--confirm-production"], "mongodb+srv://cluster.example/sbosh", "development", "yes")).toBe("apply");
    expect(() => catalogueSeedMode(["--apply"], "mongodb://127.0.0.1:27017/sbosh_test", "production", "yes")).toThrow(/Nothing was changed/);
  });

  it("rejects ambiguous or unsupported execution flags", () => {
    expect(() => catalogueSeedMode(["--confirm-production"], "mongodb://127.0.0.1/test", "development", "yes")).toThrow(/requires --apply/);
    expect(() => catalogueSeedMode(["--apply", "--apply"], "mongodb://127.0.0.1/test", "development", undefined)).toThrow(/only --apply/);
    expect(() => catalogueSeedMode(["--force"], "mongodb://127.0.0.1/test", "development", undefined)).toThrow(/only --apply/);
  });
});
