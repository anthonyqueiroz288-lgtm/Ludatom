/** OAuth 2.0 (authorization code) helpers for Google and Discord. */
export const OAUTH_STATE_COOKIE = "ludatom_oauth_state";

export interface OAuthProviderConfig {
  authorizeUrl: string;
  tokenUrl: string;
  profileUrl: string;
  scope: string;
  clientId?: string;
  clientSecret?: string;
}

export function oauthConfig(provider: string): OAuthProviderConfig | null {
  if (provider === "google") {
    return {
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      profileUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
      scope: "openid email profile",
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    };
  }
  if (provider === "discord") {
    return {
      authorizeUrl: "https://discord.com/api/oauth2/authorize",
      tokenUrl: "https://discord.com/api/oauth2/token",
      profileUrl: "https://discord.com/api/users/@me",
      scope: "identify email",
      clientId: process.env.DISCORD_CLIENT_ID,
      clientSecret: process.env.DISCORD_CLIENT_SECRET,
    };
  }
  return null;
}

export interface OAuthProfile {
  providerAccountId: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export async function exchangeCode(provider: string, config: OAuthProviderConfig, code: string, redirectUri: string): Promise<string> {
  const body = new URLSearchParams({
    client_id: config.clientId ?? "",
    client_secret: config.clientSecret ?? "",
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Falha ao trocar código (${provider}): ${response.status} ${detail.slice(0, 200)}`);
  }
  const json = (await response.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Resposta do provedor sem access_token.");
  return json.access_token;
}

export async function fetchProfile(provider: string, config: OAuthProviderConfig, accessToken: string): Promise<OAuthProfile> {
  const response = await fetch(config.profileUrl, { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
  if (!response.ok) throw new Error(`Falha ao obter perfil (${provider}): ${response.status}`);
  const json = (await response.json()) as Record<string, unknown>;
  if (provider === "google") {
    return {
      providerAccountId: String(json.sub ?? ""),
      email: typeof json.email === "string" ? json.email.toLowerCase() : null,
      displayName: String(json.name ?? json.given_name ?? "Jogador"),
      avatarUrl: typeof json.picture === "string" ? json.picture : null,
    };
  }
  const id = String(json.id ?? "");
  return {
    providerAccountId: id,
    email: typeof json.email === "string" ? json.email.toLowerCase() : null,
    displayName: String(json.global_name ?? json.username ?? "Jogador"),
    avatarUrl: typeof json.avatar === "string" && id ? `https://cdn.discordapp.com/avatars/${id}/${json.avatar}.png` : null,
  };
}
