import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const SESSION_COOKIE = "sbosh_admin";
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MIN_SESSION_SECRET_BYTES = 32;

type AdminConfiguration = {
  name: string;
  email: string;
  password: string;
  sessionSecret: string;
};

type AdminSession = {
  email: string;
  name: string;
  issuedAt: number;
  expiresAt: number;
};

function getAdminConfiguration(): AdminConfiguration | null {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_SESSION_SECRET } =
    process.env;
  const email = ADMIN_EMAIL?.trim().toLowerCase();

  if (
    !ADMIN_NAME?.trim() ||
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !ADMIN_PASSWORD ||
    ADMIN_PASSWORD.trim().length === 0 ||
    ADMIN_PASSWORD.length < 12 ||
    Buffer.byteLength(ADMIN_PASSWORD, "utf8") > 1024 ||
    !ADMIN_SESSION_SECRET ||
    Buffer.byteLength(ADMIN_SESSION_SECRET, "utf8") < MIN_SESSION_SECRET_BYTES
  ) {
    return null;
  }

  return {
    name: ADMIN_NAME.trim(),
    email,
    password: ADMIN_PASSWORD,
    sessionSecret: ADMIN_SESSION_SECRET,
  };
}

function signature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  const tooLong = leftBuffer.length > 1024 || rightBuffer.length > 1024;
  const compareLength = Math.max(
    1,
    Math.min(1024, Math.max(leftBuffer.length, rightBuffer.length)),
  );
  const leftComparable = Buffer.alloc(compareLength);
  const rightComparable = Buffer.alloc(compareLength);
  leftBuffer.copy(leftComparable, 0, 0, compareLength);
  rightBuffer.copy(rightComparable, 0, 0, compareLength);

  const matches = timingSafeEqual(leftComparable, rightComparable);
  return (
    matches &&
    !tooLong &&
    leftBuffer.length === rightBuffer.length
  );
}

export function adminCookieName(): string {
  return SESSION_COOKIE;
}

export function adminCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

export function adminCredentialsConfigured(): boolean {
  return getAdminConfiguration() !== null;
}

export function verifyAdminCredentials(email: string, password: string): boolean {
  const configuration = getAdminConfiguration();
  if (!configuration) return false;

  const normalizedEmail = email.trim().toLowerCase();
  const emailMatches = normalizedEmail === configuration.email;
  const passwordMatches = safeEqual(password, configuration.password);

  return emailMatches && passwordMatches;
}

export function createAdminSessionValue(now = Date.now()): string {
  const configuration = getAdminConfiguration();
  if (!configuration) {
    throw new Error("Administrator authentication is not configured.");
  }

  const issuedAt = Math.floor(now / 1000);
  const session: AdminSession = {
    email: configuration.email,
    name: configuration.name,
    issuedAt,
    expiresAt: issuedAt + SESSION_TTL_SECONDS,
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");

  return `${payload}.${signature(payload, configuration.sessionSecret)}`;
}

function decodeAdminSession(value: string): AdminSession | null {
  const configuration = getAdminConfiguration();
  if (!configuration) return null;

  const [payload, providedSignature, ...extraParts] = value.split(".");
  if (
    !payload ||
    !providedSignature ||
    extraParts.length > 0 ||
    !/^[A-Za-z0-9_-]+$/.test(payload) ||
    !/^[A-Za-z0-9_-]{43}$/.test(providedSignature)
  ) {
    return null;
  }

  const expectedSignature = signature(payload, configuration.sessionSecret);
  if (!safeEqual(providedSignature, expectedSignature)) return null;

  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("email" in parsed) ||
      !("name" in parsed) ||
      !("issuedAt" in parsed) ||
      !("expiresAt" in parsed) ||
      typeof parsed.email !== "string" ||
      typeof parsed.name !== "string" ||
      typeof parsed.issuedAt !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isInteger(parsed.issuedAt) ||
      !Number.isInteger(parsed.expiresAt)
    ) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.email !== configuration.email ||
      parsed.name !== configuration.name ||
      parsed.issuedAt > now ||
      parsed.expiresAt <= now ||
      parsed.expiresAt - parsed.issuedAt !== SESSION_TTL_SECONDS
    ) {
      return null;
    }

    return {
      email: parsed.email,
      name: parsed.name,
      issuedAt: parsed.issuedAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function isSameOriginMutation(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function adminIdentity(): Promise<{
  id: string;
  email: string;
  name: string;
} | null> {
  const sessionCookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sessionCookie) return null;

  const session = decodeAdminSession(sessionCookie);
  if (!session) return null;

  return {
    id: session.email,
    email: session.email,
    name: session.name,
  };
}

export async function validAdminSession(request?: Request): Promise<boolean> {
  if (
    request &&
    !["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase()) &&
    !isSameOriginMutation(request)
  ) {
    return false;
  }

  return (await adminIdentity()) !== null;
}
