import { NextResponse } from "next/server";
import {
  adminCookieName,
  adminCookieOptions,
  adminCredentialsConfigured,
  createAdminSessionValue,
  isSameOriginMutation,
  verifyAdminCredentials,
} from "@/lib/admin-auth";
import { connectDb } from "@/lib/mongodb";
import { requestIp, withinRateLimit } from "@/lib/rate-limit";

function jsonResponse(
  body: { error: string } | { ok: true },
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return jsonResponse({ error: "Invalid request." }, 403);
  }

  if (!adminCredentialsConfigured()) {
    return jsonResponse({ error: "Sign-in is currently unavailable." }, 503);
  }

  try {
    await connectDb();
    if (!(await withinRateLimit("admin-login", requestIp(request), 5))) {
      return jsonResponse(
        { error: "Too many sign-in attempts. Please try again later." },
        429,
      );
    }
  } catch {
    console.error("Admin login rate limiting is unavailable.");
    return jsonResponse({ error: "Sign-in is currently unavailable." }, 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid email or password." }, 401);
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    !("password" in body) ||
    typeof body.email !== "string" ||
    typeof body.password !== "string" ||
    body.email.trim().length === 0 ||
    body.email.length > 254 ||
    body.password.length === 0 ||
    Buffer.byteLength(body.password, "utf8") > 1024 ||
    !verifyAdminCredentials(body.email, body.password)
  ) {
    return jsonResponse({ error: "Invalid email or password." }, 401);
  }

  const response = jsonResponse({ ok: true });
  response.cookies.set(
    adminCookieName(),
    createAdminSessionValue(),
    adminCookieOptions(),
  );
  return response;
}
