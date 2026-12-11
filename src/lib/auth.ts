import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getEnv } from "@/env";

const SESSION_COOKIE_NAME = "moneylog_session";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

export interface SessionUser {
  email: string;
  name?: string;
  exp: number;
}

export function getRequestOrigin(req: Request): string {
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return new URL(req.url).origin;
}

export function isGoogleAuthConfigured(): boolean {
  const env = getEnv();
  return Boolean(
    env.GOOGLE_CLIENT_ID &&
      env.GOOGLE_CLIENT_SECRET &&
      env.ALLOWED_EMAIL &&
      env.AUTH_SECRET
  );
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
}

export function createSessionToken(user: Omit<SessionUser, "exp">): string {
  const env = getEnv();
  const secret = env.AUTH_SECRET ?? "local-dev-secret-change-me";
  const payload: SessionUser = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionUser | null {
  const env = getEnv();
  const secret = env.AUTH_SECRET ?? "local-dev-secret-change-me";
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64, secret);
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as SessionUser;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (
      env.ALLOWED_EMAIL &&
      parsed.email.toLowerCase() !== env.ALLOWED_EMAIL.toLowerCase()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  if (!isGoogleAuthConfigured()) {
    return { email: "local-dev@localhost", name: "Local Dev", exp: Infinity };
  }
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export function verifyBearerToken(req: Request): boolean {
  const env = getEnv();
  const configured = env.INGEST_BEARER_TOKEN;
  if (!configured) {
    // Allow in unconfigured local dev only when explicitly running locally without token
    return process.env.NODE_ENV !== "production";
  }
  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) return false;

  const provided = match[1].trim();
  if (provided.length !== configured.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(provided),
    Buffer.from(configured)
  );
}

export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SEC };
