import { and, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { campaignMembers, campaigns } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth/password";
import { normalizeSettings } from "@/lib/campaigns";
import { defaultPermissions } from "@/lib/permissions";
import { publishEvent } from "@/lib/realtime";
import { rateLimit } from "@/lib/rateLimit";
import { joinSchema, formatZodError } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Direct join for public campaigns (invite codes use /api/invites/[code]). */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const limit = rateLimit(`join:${user.id}`, 20, 10 * 60_000);
    if (!limit.ok) return fail(429, `Muitas tentativas. Aguarde ${limit.retryAfterSeconds}s.`);

    const parsed = joinSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));

    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!campaign) return fail(404, "Campanha não encontrada.");
    if (campaign.archivedAt) return fail(410, "Campanha arquivada.");
    if (campaign.visibility !== "public") return fail(403, "Esta campanha é privada. Peça um convite ao mestre.");

    const [existing] = await db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, user.id)))
      .limit(1);
    if (existing) return ok({ joined: true, campaignId: id, status: existing.status, alreadyMember: true });

    if (campaign.joinPasswordHash) {
      const valid = await verifyPassword(parsed.data.password ?? "", campaign.joinPasswordHash);
      if (!valid) return fail(403, "Senha da campanha incorreta.");
    }

    const settings = normalizeSettings(campaign.settings);
    const [{ value: playerCount }] = await db
      .select({ value: count() })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.role, "player"), sql`${campaignMembers.leftAt} is null`));

    let status: "active" | "pending" | "waiting" = "active";
    if (settings.table.requireApproval) status = "pending";
    else if (Number(playerCount) >= campaign.maxPlayers) status = "waiting";

    await db.insert(campaignMembers).values({ campaignId: id, userId: user.id, role: "player", permissions: defaultPermissions("player"), status });
    await logAudit({ actorId: user.id, action: "campaign.join_public", targetType: "campaign", targetId: id, metadata: { status } });
    await publishEvent({ campaignId: id, type: "member.updated", payload: { userId: user.id, action: "joined", status }, actorId: user.id });

    return ok({ joined: true, campaignId: id, status, role: "player", notice: status === "waiting" ? "Mesa cheia: você entrou na lista de espera." : undefined });
  } catch (error) {
    return handleApiError(error);
  }
}
