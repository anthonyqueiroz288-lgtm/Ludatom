import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { journalEntries, obsidianConfigs, obsidianLinks, obsidianSyncLogs } from "@/db/schema";
import { fail, handleApiError, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ownedConfig(id: string, userId: string) {
  const [config] = await db.select().from(obsidianConfigs).where(and(eq(obsidianConfigs.id, id), eq(obsidianConfigs.userId, userId))).limit(1);
  return config ?? null;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const config = await ownedConfig(id, user.id);
    if (!config) return fail(404, "Configuração não encontrada.");
    const links = await db
      .select({
        id: obsidianLinks.id,
        externalPath: obsidianLinks.externalPath,
        contentHash: obsidianLinks.contentHash,
        lastSyncedAt: obsidianLinks.lastSyncedAt,
        direction: obsidianLinks.direction,
        entryTitle: journalEntries.title,
      })
      .from(obsidianLinks)
      .leftJoin(journalEntries, eq(journalEntries.id, obsidianLinks.entryId))
      .where(eq(obsidianLinks.configId, id))
      .orderBy(desc(obsidianLinks.lastSyncedAt))
      .limit(200);
    const logs = await db
      .select()
      .from(obsidianSyncLogs)
      .where(eq(obsidianSyncLogs.configId, id))
      .orderBy(desc(obsidianSyncLogs.createdAt))
      .limit(20);
    return ok({
      config: {
        id: config.id,
        name: config.name,
        campaignId: config.campaignId,
        folder: config.folder,
        vaultName: config.vaultName,
        mapping: config.mapping,
        tokenPrefix: config.tokenPrefix,
        lastSyncAt: config.lastSyncAt?.toISOString() ?? null,
        revokedAt: config.revokedAt?.toISOString() ?? null,
      },
      links: links.map((link) => ({ ...link, lastSyncedAt: link.lastSyncedAt.toISOString() })),
      logs: logs.map((log) => ({ ...log, createdAt: log.createdAt.toISOString() })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const config = await ownedConfig(id, user.id);
    if (!config) return fail(404, "Configuração não encontrada.");
    await db.update(obsidianConfigs).set({ revokedAt: new Date() }).where(eq(obsidianConfigs.id, id));
    await logAudit({ actorId: user.id, action: "obsidian.config.revoke", targetType: "obsidian_config", targetId: id });
    return ok({ revoked: true });
  } catch (error) {
    return handleApiError(error);
  }
}
