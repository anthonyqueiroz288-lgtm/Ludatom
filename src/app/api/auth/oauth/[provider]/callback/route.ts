import { and, count, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { oauthAccounts, users } from "@/db/schema";
import { logAudit } from "@/lib/audit";
import { OAUTH_STATE_COOKIE, exchangeCode, fetchProfile, oauthConfig } from "@/lib/auth/oauth";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { randomToken, shortCode } from "@/lib/server/crypto";
import { slugify } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  const url = new URL(request.url);
  const origin = url.origin;
  const redirect = (path: string) => Response.redirect(`${origin}${path}`, 302);

  try {
    const config = oauthConfig(provider);
    if (!config?.clientId || !config.clientSecret) return redirect("/login?oauth=unconfigured");

    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const store = await cookies();
    const cookieValue = store.get(OAUTH_STATE_COOKIE)?.value;
    store.delete(OAUTH_STATE_COOKIE);
    if (!code || !state || !cookieValue || cookieValue !== `${provider}:${state}`) {
      return redirect("/login?oauth=state");
    }

    const redirectUri = `${origin}/api/auth/oauth/${provider}/callback`;
    const accessToken = await exchangeCode(provider, config, code, redirectUri);
    const profile = await fetchProfile(provider, config, accessToken);
    if (!profile.providerAccountId) return redirect("/login?oauth=profile");

    const [linked] = await db
      .select({ user: users })
      .from(oauthAccounts)
      .innerJoin(users, eq(users.id, oauthAccounts.userId))
      .where(and(eq(oauthAccounts.provider, provider as "google" | "discord"), eq(oauthAccounts.providerAccountId, profile.providerAccountId)))
      .limit(1);

    let userId = linked?.user.id ?? null;

    if (!userId && profile.email) {
      const [existing] = await db.select().from(users).where(eq(users.email, profile.email)).limit(1);
      if (existing) {
        userId = existing.id;
        if (existing.disabledAt) return redirect("/login?oauth=disabled");
        await db.insert(oauthAccounts).values({
          userId: existing.id,
          provider: provider as "google" | "discord",
          providerAccountId: profile.providerAccountId,
          email: profile.email,
        });
      }
    }

    if (!userId) {
      const [{ value: total }] = await db.select({ value: count() }).from(users);
      const base = slugify(profile.displayName) || "jogador";
      const [created] = await db
        .insert(users)
        .values({
          email: profile.email ?? `${provider}-${profile.providerAccountId}@oauth.ludatom.local`,
          passwordHash: await hashPassword(randomToken(24)),
          displayName: profile.displayName.slice(0, 60),
          handle: `${base}-${shortCode(4).toLowerCase()}`,
          role: Number(total) === 0 ? "superadmin" : "user",
          avatarUrl: profile.avatarUrl,
          emailVerifiedAt: profile.email ? new Date() : null,
        })
        .returning();
      userId = created.id;
      await db.insert(oauthAccounts).values({
        userId: created.id,
        provider: provider as "google" | "discord",
        providerAccountId: profile.providerAccountId,
        email: profile.email,
      });
    }

    await createSession(userId);
    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
    await logAudit({ actorId: userId, action: "auth.oauth_login", targetType: "user", targetId: userId, metadata: { provider } });
    return redirect("/app");
  } catch (error) {
    console.error("[ludatom] oauth callback failed", error);
    return redirect("/login?oauth=error");
  }
}
