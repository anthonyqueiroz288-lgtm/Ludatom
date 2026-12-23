import { and, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { campaignInvites, campaignMembers, campaigns } from "@/db/schema";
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

/** Accepts an invite code (with optional password) and joins the campaign. */
export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  try {
    const user = await requireUser();
    const limit = rateLimit(`join:${user.id}`, 20, 10 * 60_000);
    if (!limit.ok) return fail(429, `Muitas tentativas. Aguarde ${limit.retryAfterSeconds}s.`);

    const parsed = joinSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));

    const [invite] = await db.select().from(campaignInvites).where(eq(campaignInvites.code, code.toUpperCase())).limit(1);
    if (!invite) return fail(404, "Convite inválido.");
    if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) return fail(410, "Convite expirado.");
    if (invite.maxUses > 0 && invite.uses >= invite.maxUses) return fail(410, "Convite já utilizado.");

    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, invite.campaignId)).limit(1);
    if (!campaign) return fail(404, "Campanha não encontrada.");
    if (campaign.archivedAt) return fail(410, "Campanha arquivada.");

    const [existing] = await db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, campaign.id), eq(campaignMembers.userId, user.id)))
      .limit(1);
    if (existing) return ok({ joined: true, campaignId: campaign.id, alreadyMember: true, status: existing.status });

    if (campaign.joinPasswordHash) {
      const valid = await verifyPassword(parsed.data.password ?? "", campaign.joinPasswordHash);
      if (!valid) return fail(403, "Senha da campanha incorreta.");
    }

    const settings = normalizeSettings(campaign.settings);
    const [{ value: playerCount }] = await db
      .select({ value: count() })
      .from(campaignMembers)
      .where(
        and(
          eq(campaignMembers.campaignId, campaign.id),
          eq(campaignMembers.role, "player"),
          sql`${campaignMembers.leftAt} is null`,
        ),
      );

    if (invite.role === "spectator" && !settings.table.allowSpectators) {
      return fail(403, "Esta campanha não aceita espectadores.");
    }

    let status: "active" | "pending" | "waiting" = "active";
    if (settings.table.requireApproval) status = "pending";
    else if (invite.role === "player" && Number(playerCount) >= campaign.maxPlayers) status = "waiting";

    await db.insert(campaignMembers).values({
      campaignId: campaign.id,
      userId: user.id,
      role: invite.role,
      permissions: defaultPermissions(invite.role),
      status,
    });
    await db
      .update(campaignInvites)
      .set({ uses: invite.uses + 1 })
      .where(eq(campaignInvites.id, invite.id));

    await logAudit({
      actorId: user.id,
      action: "campaign.join",
      targetType: "campaign",
      targetId: campaign.id,
      metadata: { role: invite.role, status },
    });
    await publishEvent({
      campaignId: campaign.id,
      type: "member.updated",
      payload: { userId: user.id, action: "joined", status },
      actorId: user.id,
    });

    return ok({ joined: true, campaignId: campaign.id, status, role: invite.role, notice: status === "waiting" ? "Mesa cheia: você entrou na lista de espera." : undefined });
  } catch (error) {
    return handleApiError(error);
  }
}
