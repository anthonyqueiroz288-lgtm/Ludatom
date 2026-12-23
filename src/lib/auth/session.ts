import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { hashSessionToken, randomToken } from "@/lib/server/crypto";
import type { GlobalRole } from "@/lib/types";

export const SESSION_COOKIE = "ludatom_session";
export const LOCALE_COOKIE = "ludatom_locale";
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  handle: string;
  role: GlobalRole;
  avatarUrl: string | null;
  locale: string;
  theme: string;
  settings: Record<string, unknown>;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  sessionId: string;
}

export async function createSession(userId: string): Promise<string> {
  const token = randomToken(32);
  const headerList = await headers();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({
    userId,
    tokenHash: hashSessionToken(token),
    expiresAt,
    ip: headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: truncateUa(headerList.get("user-agent")),
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return token;
}

function truncateUa(ua: string | null): string | null {
  if (!ua) return null;
  return ua.slice(0, 300);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const tokenHash = hashSessionToken(token);
    const rows = await db
      .select({
        sessionId: sessions.id,
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    if (row.user.disabledAt) return null;
    return {
      id: row.user.id,
      email: row.user.email,
      displayName: row.user.displayName,
      handle: row.user.handle,
      role: row.user.role,
      avatarUrl: row.user.avatarUrl,
      locale: row.user.locale,
      theme: row.user.theme,
      settings: row.user.settings,
      emailVerified: Boolean(row.user.emailVerifiedAt),
      twoFactorEnabled: row.user.twoFactorEnabled,
      sessionId: row.sessionId,
    };
  } catch {
    return null;
  }
}

export async function destroyCurrentSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenHash, hashSessionToken(token)));
  }
  store.delete(SESSION_COOKIE);
}

export async function revokeSession(sessionId: string, userId: string): Promise<void> {
  await db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Server-side route guard. Never trust client-provided roles. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Autenticação necessária.");
  return user;
}

export async function requireRole(roles: GlobalRole[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) throw new HttpError(403, "Permissão insuficiente.");
  return user;
}

export function isStaff(role: GlobalRole): boolean {
  return role === "superadmin" || role === "admin" || role === "moderator";
}
