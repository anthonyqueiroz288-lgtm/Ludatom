import { count, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, assets, auditLogs, campaigns, reports, sessions, users } from "@/db/schema";
import { handleApiError, ok } from "@/lib/api";
import { requireRole } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin overview. Moderators get reports, admins/superadmins additionally get users, logs and settings. */
export async function GET() {
  try {
    const user = await requireRole(["superadmin", "admin", "moderator"]);
    const canAdmin = user.role === "superadmin" || user.role === "admin";

    const [[userCount], [campaignCount], [assetCount], [openReports], [activeSessions], [eventCount]] = await Promise.all([
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(campaigns),
      db.select({ value: count() }).from(assets),
      db.select({ value: count() }).from(reports).where(eq(reports.status, "open")),
      db.select({ value: count() }).from(sessions).where(sql`${sessions.revokedAt} is null and ${sessions.expiresAt} > now()`),
      db.select({ value: sql<number>`count(*)` }).from(sql`room_events`),
    ]);

    const reportRows = await db
      .select({
        id: reports.id,
        targetType: reports.targetType,
        targetId: reports.targetId,
        reason: reports.reason,
        details: reports.details,
        status: reports.status,
        createdAt: reports.createdAt,
        resolutionNotes: reports.resolutionNotes,
        reporterName: users.displayName,
      })
      .from(reports)
      .leftJoin(users, eq(users.id, reports.reporterId))
      .orderBy(desc(reports.createdAt))
      .limit(60);

    const userRows = canAdmin
      ? await db
          .select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            handle: users.handle,
            role: users.role,
            disabledAt: users.disabledAt,
            createdAt: users.createdAt,
            lastSeenAt: users.lastSeenAt,
            emailVerifiedAt: users.emailVerifiedAt,
            twoFactorEnabled: users.twoFactorEnabled,
          })
          .from(users)
          .orderBy(desc(users.createdAt))
          .limit(120)
      : [];

    const logRows = canAdmin
      ? await db
          .select({
            id: auditLogs.id,
            action: auditLogs.action,
            targetType: auditLogs.targetType,
            targetId: auditLogs.targetId,
            metadata: auditLogs.metadata,
            ip: auditLogs.ip,
            createdAt: auditLogs.createdAt,
            actorName: users.displayName,
          })
          .from(auditLogs)
          .leftJoin(users, eq(users.id, auditLogs.actorId))
          .orderBy(desc(auditLogs.id))
          .limit(100)
      : [];

    const settings = canAdmin ? await db.select().from(appSettings) : [];

    return ok({
      viewer: { id: user.id, role: user.role },
      canAdmin,
      stats: {
        users: Number(userCount?.value ?? 0),
        campaigns: Number(campaignCount?.value ?? 0),
        assets: Number(assetCount?.value ?? 0),
        openReports: Number(openReports?.value ?? 0),
        activeSessions: Number(activeSessions?.value ?? 0),
        roomEvents: Number(eventCount?.value ?? 0),
      },
      reports: reportRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      users: userRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
        disabledAt: row.disabledAt?.toISOString() ?? null,
        emailVerified: Boolean(row.emailVerifiedAt),
      })),
      auditLogs: logRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      settings: settings.map((row) => ({ key: row.key, value: row.value, updatedAt: row.updatedAt.toISOString() })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
