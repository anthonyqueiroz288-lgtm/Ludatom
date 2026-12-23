import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { campaignInvites, campaignMembers, campaigns, maps, users } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { getCampaignAccess, normalizeSettings, sanitizeCampaign } from "@/lib/campaigns";
import { isGm } from "@/lib/permissions";
import { hashPassword } from "@/lib/auth/password";
import { campaignUpdateSchema, formatZodError } from "@/lib/validation";
import { publishEvent } from "@/lib/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const access = await getCampaignAccess(id, user, { allowPublic: true });

    const memberRows = await db
      .select({
        userId: campaignMembers.userId,
        role: campaignMembers.role,
        status: campaignMembers.status,
        characterId: campaignMembers.characterId,
        joinedAt: campaignMembers.joinedAt,
        displayName: users.displayName,
        handle: users.handle,
        avatarUrl: users.avatarUrl,
      })
      .from(campaignMembers)
      .innerJoin(users, eq(users.id, campaignMembers.userId))
      .where(eq(campaignMembers.campaignId, id))
      .orderBy(campaignMembers.joinedAt);

    const gm = isGm(access.actor) && access.isMember;
    const invites = gm
      ? await db
          .select({ code: campaignInvites.code, role: campaignInvites.role, maxUses: campaignInvites.maxUses, uses: campaignInvites.uses, expiresAt: campaignInvites.expiresAt })
          .from(campaignInvites)
          .where(eq(campaignInvites.campaignId, id))
          .orderBy(desc(campaignInvites.createdAt))
          .limit(12)
      : [];

    const [{ value: mapCount }] = await db
      .select({ value: sql<number>`count(*)` })
      .from(maps)
      .where(eq(maps.campaignId, id));

    return ok({
      campaign: sanitizeCampaign(access.campaign),
      role: access.actor.role,
      isMember: access.isMember,
      permissions: access.actor.permissions,
      members: memberRows.map((row) => ({ ...row, joinedAt: row.joinedAt.toISOString() })),
      invites: invites.map((invite) => ({ ...invite, expiresAt: invite.expiresAt?.toISOString() ?? null })),
      mapCount: Number(mapCount ?? 0),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const access = await getCampaignAccess(id, user, { requireMember: true });
    if (!isGm(access.actor)) return fail(403, "Somente o mestre pode alterar a campanha.");

    const parsed = campaignUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.coverUrl !== undefined) patch.coverUrl = input.coverUrl;
    if (input.visibility !== undefined) patch.visibility = input.visibility;
    if (input.maxPlayers !== undefined) {
      const [{ value: currentPlayers }] = await db
        .select({ value: sql<number>`count(*)` })
        .from(campaignMembers)
        .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.role, "player")));
      if (input.maxPlayers < Number(currentPlayers)) {
        return fail(400, `A campanha já tem ${Number(currentPlayers)} jogadores.`);
      }
      patch.maxPlayers = input.maxPlayers;
    }
    if (input.joinPassword !== undefined) {
      patch.joinPasswordHash = input.joinPassword ? await hashPassword(input.joinPassword) : null;
    }
    if (input.settings !== undefined) {
      patch.settings = normalizeSettings({ ...(access.campaign.settings as unknown as Record<string, unknown>), ...input.settings });
    }
    if (input.archived !== undefined) patch.archivedAt = input.archived ? new Date() : null;

    const [updated] = await db.update(campaigns).set(patch).where(eq(campaigns.id, id)).returning();
    await logAudit({ actorId: user.id, action: "campaign.update", targetType: "campaign", targetId: id, metadata: { fields: Object.keys(patch) } });
    await publishEvent({
      campaignId: id,
      type: "system.notice",
      payload: { scope: "table", text: "Configurações da campanha atualizadas." },
      actorId: user.id,
    });
    return ok({ campaign: sanitizeCampaign(updated) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!campaign) return fail(404, "Campanha não encontrada.");
    if (campaign.ownerId !== user.id && user.role !== "superadmin") return fail(403, "Somente o mestre responsável pode arquivar a campanha.");
    await db.update(campaigns).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(campaigns.id, id));
    await logAudit({ actorId: user.id, action: "campaign.archive", targetType: "campaign", targetId: id });
    return ok({ archived: true });
  } catch (error) {
    return handleApiError(error);
  }
}
