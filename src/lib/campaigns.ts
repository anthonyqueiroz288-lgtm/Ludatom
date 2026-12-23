import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { campaignMembers, campaigns } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { mergePermissions, defaultPermissions } from "@/lib/permissions";
import type { ActorLike } from "@/lib/permissions";
import type { CampaignRole, CampaignSettings } from "@/lib/types";

export type CampaignRow = typeof campaigns.$inferSelect;
export type MemberRow = typeof campaignMembers.$inferSelect;

export function defaultCampaignSettings(): CampaignSettings {
  return {
    survival: {},
    dice: { style: "classic", animate3d: true, sound: true },
    audio: { enabled: true, master: 0.6, ambiance: null },
    table: { visionMode: "individual", requireApproval: false, allowSpectators: true, gridSnap: true },
    combat: { trackInitiative: true, autoRoundAdvance: false },
  };
}

/** Normalises whatever is stored so new settings keys always have defaults. */
export function normalizeSettings(value: unknown): CampaignSettings {
  const base = defaultCampaignSettings();
  if (!value || typeof value !== "object") return base;
  const raw = value as Record<string, unknown>;
  const pick = <T extends object>(key: string): T => ({ ...(base[key as keyof CampaignSettings] as object), ...((raw[key] as object) ?? {}) }) as T;
  return {
    survival: { ...base.survival, ...((raw.survival as Record<string, boolean>) ?? {}) },
    dice: pick("dice"),
    audio: pick("audio"),
    table: pick("table"),
    combat: pick("combat"),
  };
}

export interface CampaignAccess {
  campaign: CampaignRow;
  membership: MemberRow | null;
  actor: ActorLike;
  isMember: boolean;
}

/**
 * Loads a campaign and the caller's effective permissions.
 * Authorization is always resolved here, server-side.
 */
export async function getCampaignAccess(
  campaignId: string,
  user: { id: string; role: string },
  options: { requireMember?: boolean; allowPublic?: boolean } = {},
): Promise<CampaignAccess> {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId)).limit(1);
  if (!campaign) throw new HttpError(404, "Campanha não encontrada.");

  const [member] = await db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, user.id)))
    .limit(1);

  const role: CampaignRole = member?.role ?? "spectator";
  const permissions = member ? mergePermissions(defaultPermissions(role), member.permissions) : defaultPermissions("spectator");

  const actor: ActorLike = {
    userId: user.id,
    role: member ? role : campaign.ownerId === user.id ? "gm" : "spectator",
    permissions: campaign.ownerId === user.id ? defaultPermissions("gm") : permissions,
    characterId: member?.characterId ?? null,
  };

  if (campaign.ownerId === user.id) {
    actor.role = "gm";
  }

  const isMember = Boolean(member) || campaign.ownerId === user.id;

  if (options.requireMember && !isMember) {
    if (!(options.allowPublic && campaign.visibility === "public")) {
      throw new HttpError(403, "Você não participa desta campanha.");
    }
  }
  if (campaign.archivedAt && !isMember) {
    throw new HttpError(403, "Campanha arquivada.");
  }

  return {
    campaign: { ...campaign, settings: normalizeSettings(campaign.settings) },
    membership: member ?? null,
    actor,
    isMember,
  };
}

export function sanitizeCampaign(campaign: CampaignRow) {
  const { joinPasswordHash: _joinPasswordHash, ...rest } = campaign;
  void _joinPasswordHash;
  return { ...rest, settings: normalizeSettings(campaign.settings) };
}
