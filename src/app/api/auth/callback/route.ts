import { NextResponse } from "next/server";
import { getEnv } from "@/env";
import {
  createSessionToken,
  getRequestOrigin,
  isGoogleAuthConfigured,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
} from "@/lib/auth";

export async function GET(req: Request) {
  if (!isGoogleAuthConfigured()) {
    return NextResponse.redirect(new URL("/", req.url));
  }

  const env = getEnv();
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (!code) {
    return NextResponse.json({ error: "Missing OAuth code" }, { status: 400 });
  }

  const origin = getRequestOrigin(req);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${origin}/api/auth/callback`,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.json(
      { error: "Failed to exchange Google OAuth token" },
      { status: 401 }
    );
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return NextResponse.json({ error: "No access token" }, { status: 401 });
  }

  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const userInfo = (await userRes.json()) as { email?: string; name?: string };

  if (
    !userInfo.email ||
    userInfo.email.toLowerCase() !== env.ALLOWED_EMAIL!.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "此帳號不在白名單內，拒絕存取" },
      { status: 403 }
    );
  }

  const sessionToken = createSessionToken({
    email: userInfo.email,
    ...(userInfo.name ? { name: userInfo.name } : {}),
  });

  const response = NextResponse.redirect(new URL("/", origin));
  response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  });
  return response;
}
