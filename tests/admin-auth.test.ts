import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionState = vi.hoisted(() => ({ value: "" }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "sbosh_admin" && sessionState.value
        ? { value: sessionState.value }
        : undefined,
  }),
}));

vi.mock("@/lib/mongodb", () => ({
  connectDb: vi.fn(async () => undefined),
}));

vi.mock("@/lib/rate-limit", () => ({
  requestIp: vi.fn(() => "198.51.100.10"),
  withinRateLimit: vi.fn(async () => true),
}));

import {
  adminCookieOptions,
  adminCredentialsConfigured,
  adminIdentity,
  createAdminSessionValue,
  isSameOriginMutation,
  validAdminSession,
  verifyAdminCredentials,
} from "@/lib/admin-auth";
import { POST as login } from "@/app/api/admin/login/route";
import { POST as logout } from "@/app/api/admin/logout/route";
import { POST as createExtra } from "@/app/api/admin/extras/route";
import { withinRateLimit } from "@/lib/rate-limit";

const testCredentials = {
  ADMIN_NAME: "Test Administrator",
  ADMIN_EMAIL: "admin@example.test",
  ADMIN_PASSWORD: "test-only-private-password",
  ADMIN_SESSION_SECRET: "test-only-admin-session-secret-at-least-32-bytes",
};

function loginRequest(body: unknown, origin?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (origin) headers.set("origin", origin);
  return new Request("http://localhost/api/admin/login", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const [key, value] of Object.entries(testCredentials)) {
    vi.stubEnv(key, value);
  }
  vi.mocked(withinRateLimit).mockResolvedValue(true);
  sessionState.value = "";
});

afterEach(() => {
  vi.unstubAllEnvs();
  sessionState.value = "";
});

describe("environment-configured admin credentials", () => {
  it("authenticates case-insensitive email and the exact configured password", () => {
    expect(verifyAdminCredentials("  ADMIN@EXAMPLE.TEST ", testCredentials.ADMIN_PASSWORD)).toBe(true);
    expect(verifyAdminCredentials("another@example.test", testCredentials.ADMIN_PASSWORD)).toBe(false);
    expect(verifyAdminCredentials(testCredentials.ADMIN_EMAIL, "different")).toBe(false);
    expect(verifyAdminCredentials("", "")).toBe(false);
  });

  it("fails closed when any required authentication setting is missing", async () => {
    for (const key of Object.keys(testCredentials) as (keyof typeof testCredentials)[]) {
      vi.stubEnv(key, "");
      expect(adminCredentialsConfigured()).toBe(false);
      expect(verifyAdminCredentials(testCredentials.ADMIN_EMAIL, testCredentials.ADMIN_PASSWORD)).toBe(false);
      vi.stubEnv(key, testCredentials[key]);
    }

    vi.stubEnv("ADMIN_SESSION_SECRET", "");
    expect(() => createAdminSessionValue()).toThrow();
    expect(await adminIdentity()).toBeNull();
  });

  it("rejects empty credentials and returns a generic invalid-credentials response", async () => {
    for (const credentials of [
      { email: "", password: "" },
      { email: "wrong@example.test", password: testCredentials.ADMIN_PASSWORD },
      { email: testCredentials.ADMIN_EMAIL, password: "wrong-password" },
    ]) {
      const response = await login(loginRequest(credentials));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Invalid email or password." });
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("creates an HttpOnly, SameSite strict session cookie after successful login", async () => {
    const response = await login(
      loginRequest(
        { email: " ADMIN@EXAMPLE.TEST ", password: testCredentials.ADMIN_PASSWORD },
        "http://localhost",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toContain("sbosh_admin=");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")?.toLowerCase()).toContain("samesite=strict");
  });

  it("disables login when configuration is absent and rejects cross-origin login", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "");
    const unconfigured = await login(loginRequest({ email: "admin@example.test", password: "x" }));
    expect(unconfigured.status).toBe(503);

    vi.stubEnv("ADMIN_PASSWORD", testCredentials.ADMIN_PASSWORD);
    const crossOrigin = await login(
      loginRequest(
        { email: testCredentials.ADMIN_EMAIL, password: testCredentials.ADMIN_PASSWORD },
        "https://attacker.example",
      ),
    );
    expect(crossOrigin.status).toBe(403);
  });

  it("rate limits repeated login attempts", async () => {
    vi.mocked(withinRateLimit).mockResolvedValue(false);
    const response = await login(
      loginRequest({
        email: testCredentials.ADMIN_EMAIL,
        password: testCredentials.ADMIN_PASSWORD,
      }),
    );

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      error: "Too many sign-in attempts. Please try again later.",
    });
  });
});

describe("signed administrator sessions and request authorization", () => {
  it("accepts a valid session and returns only the configured identity", async () => {
    sessionState.value = createAdminSessionValue();

    expect(await adminIdentity()).toEqual({
      id: testCredentials.ADMIN_EMAIL,
      email: testCredentials.ADMIN_EMAIL,
      name: testCredentials.ADMIN_NAME,
    });
    expect(await validAdminSession()).toBe(true);
  });

  it("rejects expired, malformed and incorrectly signed sessions", async () => {
    sessionState.value = createAdminSessionValue(Date.now() - 9 * 60 * 60 * 1000);
    expect(await adminIdentity()).toBeNull();

    sessionState.value = "not-a-valid-session";
    expect(await adminIdentity()).toBeNull();

    const validValue = createAdminSessionValue();
    const replacement = validValue.endsWith("A") ? "B" : "A";
    sessionState.value = `${validValue.slice(0, -1)}${replacement}`;
    expect(await adminIdentity()).toBeNull();
  });

  it("enforces same-origin mutation requests and ignores browser-supplied identity", async () => {
    sessionState.value = createAdminSessionValue();
    const crossOriginRequest = new Request("http://localhost/api/admin/extras", {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    });
    const sameOriginRequest = new Request("http://localhost/api/admin/extras", {
      method: "POST",
      headers: { origin: "http://localhost" },
    });
    expect(isSameOriginMutation(crossOriginRequest)).toBe(false);
    expect(await validAdminSession(crossOriginRequest)).toBe(false);
    expect(await validAdminSession(sameOriginRequest)).toBe(true);

    sessionState.value = "";
    const forgedRequest = new Request("http://localhost/api/admin/extras", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ admin: true, role: "admin", name: testCredentials.ADMIN_NAME }),
    });
    expect((await createExtra(forgedRequest)).status).toBe(401);
  });

  it("clears the session cookie on same-origin logout", async () => {
    const response = await logout(
      new Request("http://localhost/api/admin/logout", {
        method: "POST",
        headers: { origin: "http://localhost" },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toContain("sbosh_admin=;");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(adminCookieOptions()).toMatchObject({
      httpOnly: true,
      sameSite: "strict",
      path: "/",
    });
    vi.stubEnv("NODE_ENV", "production");
    expect(adminCookieOptions().secure).toBe(true);
  });
});
