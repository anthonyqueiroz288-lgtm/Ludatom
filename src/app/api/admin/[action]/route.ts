import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, assets, campaigns, reports, sessions, users } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireRole } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { GLOBAL_ROLES } from "@/lib/types";
import type { GlobalRole } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Administrative actions. Every branch re-checks the caller's global role server-side. */
export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  try {
    const body = (await readJson(request)) as Record<string, unknown>;

    if (action === "set-role") {
      const actor = await requireRole(["superadmin"]);
      const userId = String(body.userId ?? "");
      const role = String(body.role ?? "") as GlobalRole;
      if (!GLOBAL_ROLES.includes(role)) return fail(400, "Função inválida.");
      if (userId === actor.id) return fail(400, "Você não pode alterar a própria função.");
      const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!target) return fail(404, "Usuário não encontrado.");
      await db.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, userId));
      await logAudit({ actorId: actor.id, action: "admin.set_role", targetType: "user", targetId: userId, metadata: { from: target.role, to: role } });
      return ok({ userId, role });
    }

    if (action === "disable-user" || action === "enable-user") {
      const actor = await requireRole(["superadmin", "admin"]);
      const userId = String(body.userId ?? "");
      if (userId === actor.id) return fail(400, "Você não pode alterar a própria conta.");
      const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!target) return fail(404, "Usuário não encontrado.");
      if (target.role === "superadmin" && actor.role !== "superadmin") return fail(403, "Somente um superadministrador pode alterar outro superadministrador.");
      const disabling = action === "disable-user";
      await db.update(users).set({ disabledAt: disabling ? new Date() : null, updatedAt: new Date() }).where(eq(users.id, userId));
      if (disabling) {
        await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, userId));
      }
      await logAudit({ actorId: actor.id, action: `admin.${action}`, targetType: "user", targetId: userId });
      return ok({ userId, disabled: disabling });
    }

    if (action === "resolve-report") {
      const actor = await requireRole(["superadmin", "admin", "moderator"]);
      const reportId = String(body.reportId ?? "");
      const status = String(body.status ?? "dismissed");
      if (!["open", "dismissed", "actioned"].includes(status)) return fail(400, "Status inválido.");
      const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
      if (!report) return fail(404, "Denúncia não encontrada.");
      await db
        .update(reports)
        .set({ status: status as "open" | "dismissed" | "actioned", resolutionNotes: String(body.notes ?? "").slice(0, 2000), handledBy: actor.id, updatedAt: new Date() })
        .where(eq(reports.id, reportId));
      await logAudit({ actorId: actor.id, action: "admin.resolve_report", targetType: "report", targetId: reportId, metadata: { status } });
      return ok({ reportId, status });
    }

    if (action === "delete-asset") {
      const actor = await requireRole(["superadmin", "admin", "moderator"]);
      const assetId = String(body.assetId ?? "");
      await db.delete(assets).where(eq(assets.id, assetId));
      await logAudit({ actorId: actor.id, action: "admin.delete_asset", targetType: "asset", targetId: assetId });
      return ok({ deleted: assetId });
    }

    if (action === "delete-campaign") {
      const actor = await requireRole(["superadmin"]);
      const campaignId = String(body.campaignId ?? "");
      await db.delete(campaigns).where(eq(campaigns.id, campaignId));
      await logAudit({ actorId: actor.id, action: "admin.delete_campaign", targetType: "campaign", targetId: campaignId });
      return ok({ deleted: campaignId });
    }

    if (action === "global-setting") {
      const actor = await requireRole(["superadmin"]);
      const key = String(body.key ?? "").trim().slice(0, 80);
      if (!key) return fail(400, "Chave obrigatória.");
      const value = (body.value ?? {}) as Record<string, unknown>;
      await db
        .insert(appSettings)
        .values({ key, value })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
      await logAudit({ actorId: actor.id, action: "admin.global_setting", targetType: "setting", targetId: key });
      return ok({ key, value });
    }

    if (action === "revoke-user-sessions") {
      const actor = await requireRole(["superadmin", "admin"]);
      const userId = String(body.userId ?? "");
      await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, userId));
      await logAudit({ actorId: actor.id, action: "admin.revoke_sessions", targetType: "user", targetId: userId });
      return ok({ userId, revoked: true });
    }

    return fail(404, "Ação administrativa desconhecida.");
  } catch (error) {
    return handleApiError(error);
  }
}
