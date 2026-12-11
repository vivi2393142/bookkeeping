import { NextResponse } from "next/server";
import { getEnv } from "@/env";
import { isGoogleAuthConfigured } from "@/lib/auth";

export async function GET() {
  if (!isGoogleAuthConfigured()) {
    return NextResponse.json(
      { error: "Google OAuth 尚未設定，目前為本機測試模式" },
      { status: 400 }
    );
  }
  const env = getEnv();
  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  const redirectUri = `${baseUrl}/api/auth/callback`;
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
  });

  return NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
}
