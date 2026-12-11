import { NextResponse } from "next/server";
import { getEnv } from "@/env";
import { getRequestOrigin, isGoogleAuthConfigured } from "@/lib/auth";

export async function GET(req: Request) {
  if (!isGoogleAuthConfigured()) {
    return NextResponse.json(
      { error: "Google OAuth 尚未設定，目前為本機測試模式" },
      { status: 400 }
    );
  }
  const env = getEnv();
  const baseUrl = getRequestOrigin(req);
  const redirectUri = `${baseUrl}/api/auth/callback`;
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
    prompt: "consent",
  });

  return NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
}
