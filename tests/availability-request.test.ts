import { describe, expect, it } from "vitest";
import { buildAvailabilityRequestUrl } from "@/lib/availability-request";

describe("booking availability requests", () => {
  it("uses only the date and selected services or packages", () => {
    const url = new URL(buildAvailabilityRequestUrl("2026-12-05", [
      { serviceId: "service-one" },
      { packageId: "package-two" },
    ]), "http://localhost");
    expect(url.searchParams.get("date")).toBe("2026-12-05");
    expect(JSON.parse(url.searchParams.get("items") || "[]")).toEqual([
      { serviceId: "service-one" },
      { packageId: "package-two" },
    ]);
    expect(url.searchParams.has("extras")).toBe(false);
  });

  it("changes when the date or service/package selection changes", () => {
    const initial = buildAvailabilityRequestUrl("2026-12-05", [{ serviceId: "service-one" }]);
    expect(buildAvailabilityRequestUrl("2026-12-06", [{ serviceId: "service-one" }])).not.toBe(initial);
    expect(buildAvailabilityRequestUrl("2026-12-05", [{ packageId: "package-one" }])).not.toBe(initial);
  });
});
