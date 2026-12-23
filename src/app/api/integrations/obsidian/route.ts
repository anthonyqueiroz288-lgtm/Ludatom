import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { obsidianConfigs, obsidianLinks } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { getCampaignAccess } from "@/lib/campaigns";
import { isGm } from "@/lib/permissions";
import { randomToken, sha256 } from "@/lib/server/crypto";
import { formatZodError, obsidianConfigSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    const configs = await db
      .select()
      .from(obsidianConfigs)
      .where(and(eq(obsidianConfigs.userId, user.id), isNull(obsidianConfigs.revokedAt)))
      .orderBy(desc(obsidianConfigs.createdAt));
    const links = await db
      .select({ configId: obsidianLinks.configId, value: sql<number>`count(*)` })
      .from(obsidianLinks)
      .groupBy(obsidianLinks.configId);
    const linkMap = new Map(links.map((row) => [row.configId, Number(row.value)]));
    return ok({
      configs: configs.map((config) => ({
        id: config.id,
        name: config.name,
        campaignId: config.campaignId,
        folder: config.folder,
        vaultName: config.vaultName,
        mapping: config.mapping,
        tokenPrefix: config.tokenPrefix,
        lastSyncAt: config.lastSyncAt?.toISOString() ?? null,
        createdAt: config.createdAt.toISOString(),
        linkedNotes: linkMap.get(config.id) ?? 0,
      })),
      endpoint: "/api/v1/notes",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const parsed = obsidianConfigSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;

    if (input.campaignId) {
      const access = await getCampaignAccess(input.campaignId, user, { requireMember: true });
      if (!isGm(access.actor)) return fail(403, "Somente o mestre pode conectar o cofre Obsidian desta campanha.");
    }

    const token = randomToken(24);
    const [config] = await db
      .insert(obsidianConfigs)
      .values({
        userId: user.id,
        campaignId: input.campaignId ?? null,
        name: input.name,
        tokenHash: sha256(token),
        tokenPrefix: token.slice(0, 8),
        folder: input.folder ?? "Ludatom",
        vaultName: input.vaultName ?? null,
        mapping: input.mapping ?? { note: true, npc: true, location: true, quest: true, clue: true, handout: true },
      })
      .returning();

    await logAudit({ actorId: user.id, action: "obsidian.config.create", targetType: "obsidian_config", targetId: config.id });
    return ok(
      {
        config: { id: config.id, name: config.name, tokenPrefix: config.tokenPrefix, campaignId: config.campaignId },
        token,
        endpoint: "/api/v1/notes",
        notice: "Guarde o token: ele não será exibido novamente e é a única credencial do plugin.",
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}
