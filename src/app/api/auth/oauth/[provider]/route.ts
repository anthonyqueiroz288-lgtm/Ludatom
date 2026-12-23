import { cookies } from "next/headers";
import { fail, handleApiError } from "@/lib/api";
import { OAUTH_STATE_COOKIE, oauthConfig } from "@/lib/auth/oauth";
import { randomToken } from "@/lib/server/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  const origin = new URL(request.url).origin;
  try {
    const config = oauthConfig(provider);
    if (!config) return fail(404, "Provedor OAuth desconhecido.");
    if (!config.clientId || !config.clientSecret) {
      return fail(
        501,
        `Login com ${provider} não está configurado neste servidor. Defina ${provider.toUpperCase()}_CLIENT_ID e ${provider.toUpperCase()}_CLIENT_SECRET.`,
      );
    }
    const state = randomToken(16);
    const store = await cookies();
    store.set(OAUTH_STATE_COOKIE, `${provider}:${state}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 600,
    });
    const redirectUri = `${origin}/api/auth/oauth/${provider}/callback`;
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: config.scope,
      state,
    });
    if (provider === "google") params.set("access_type", "online");
    return Response.redirect(`${config.authorizeUrl}?${params.toString()}`, 302);
  } catch (error) {
    return handleApiError(error);
  }
}
