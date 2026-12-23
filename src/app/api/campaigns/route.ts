import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { campaignMembers, campaigns, gameSystems, maps, sheetTemplates } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { defaultCampaignSettings, normalizeSettings } from "@/lib/campaigns";
import { defaultFog, defaultLayers, defaultMapSettings } from "@/lib/commands/session";
import { defaultPermissions } from "@/lib/permissions";
import { rateLimit } from "@/lib/rateLimit";
import { formatZodError, campaignCreateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    const owned = await db.select().from(campaigns).where(eq(campaigns.ownerId, user.id)).orderBy(desc(campaigns.updatedAt));
    const memberRows = await db
      .select({ campaign: campaigns, role: campaignMembers.role, status: campaignMembers.status })
      .from(campaignMembers)
      .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
      .where(eq(campaignMembers.userId, user.id))
      .orderBy(desc(campaigns.updatedAt));
    const publicRows = await db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.visibility, "public"), isNull(campaigns.archivedAt)))
      .orderBy(desc(campaigns.updatedAt))
      .limit(40);

    const memberCounts = await db
      .select({ campaignId: campaignMembers.campaignId, value: count() })
      .from(campaignMembers)
      .groupBy(campaignMembers.campaignId);
    const mapCounts = await db.select({ campaignId: maps.campaignId, value: count() }).from(maps).groupBy(maps.campaignId);
    const countMap = new Map(memberCounts.map((row) => [row.campaignId, Number(row.value)]));
    const mapMap = new Map(mapCounts.map((row) => [row.campaignId, Number(row.value)]));

    const entries = new Map<string, Record<string, unknown>>();
    for (const campaign of owned) {
      entries.set(campaign.id, {
        id: campaign.id,
        name: campaign.name,
        description: campaign.description,
        coverUrl: campaign.coverUrl,
        systemName: campaign.systemName,
        visibility: campaign.visibility,
        maxPlayers: campaign.maxPlayers,
        activeMapId: campaign.activeMapId,
        archived: Boolean(campaign.archivedAt),
        updatedAt: campaign.updatedAt.toISOString(),
        createdAt: campaign.createdAt.toISOString(),
        isOwner: true,
        role: "gm",
        memberCount: countMap.get(campaign.id) ?? 0,
        mapCount: mapMap.get(campaign.id) ?? 0,
      });
    }
    for (const row of memberRows) {
      if (entries.has(row.campaign.id)) continue;
      entries.set(row.campaign.id, {
        id: row.campaign.id,
        name: row.campaign.name,
        description: row.campaign.description,
        coverUrl: row.campaign.coverUrl,
        systemName: row.campaign.systemName,
        visibility: row.campaign.visibility,
        maxPlayers: row.campaign.maxPlayers,
        activeMapId: row.campaign.activeMapId,
        archived: Boolean(row.campaign.archivedAt),
        updatedAt: row.campaign.updatedAt.toISOString(),
        createdAt: row.campaign.createdAt.toISOString(),
        isOwner: false,
        role: row.role,
        status: row.status,
        memberCount: countMap.get(row.campaign.id) ?? 0,
        mapCount: mapMap.get(row.campaign.id) ?? 0,
      });
    }
    const discoverable = publicRows
      .filter((campaign) => !entries.has(campaign.id))
      .map((campaign) => ({
        id: campaign.id,
        name: campaign.name,
        description: campaign.description,
        coverUrl: campaign.coverUrl,
        systemName: campaign.systemName,
        visibility: campaign.visibility,
        maxPlayers: campaign.maxPlayers,
        updatedAt: campaign.updatedAt.toISOString(),
        role: null,
        memberCount: countMap.get(campaign.id) ?? 0,
        mapCount: mapMap.get(campaign.id) ?? 0,
      }));

    const systems = await db.select().from(gameSystems).orderBy(gameSystems.name);

    return ok({
      campaigns: Array.from(entries.values()),
      discoverable,
      systems: systems.map((system) => ({
        id: system.id,
        slug: system.slug,
        name: system.name,
        description: system.description,
        diceStyle: system.diceStyle,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`campaign-create:${user.id}`, 12, 60 * 60_000);
    if (!limit.ok) return fail(429, `Limite de criação de campanhas atingido. Aguarde ${limit.retryAfterSeconds}s.`);

    const parsed = campaignCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;

    let systemName = input.systemName?.trim() || "Sistema próprio";
    let systemId: string | null = input.systemId ?? null;
    let defaultSheet = null;
    if (systemId) {
      const [system] = await db.select().from(gameSystems).where(eq(gameSystems.id, systemId)).limit(1);
      if (!system) return fail(400, "Sistema de RPG inválido.");
      systemName = system.name;
      defaultSheet = system.defaultSheetSchema ?? null;
    } else {
      systemId = null;
    }

    const settings = defaultCampaignSettings();
    const [campaign] = await db
      .insert(campaigns)
      .values({
        ownerId: user.id,
        name: input.name,
        description: input.description ?? "",
        coverUrl: input.coverUrl ?? null,
        systemId,
        systemName,
        visibility: input.visibility ?? "private",
        maxPlayers: input.maxPlayers ?? 20,
        settings,
      })
      .returning();

    await db.insert(campaignMembers).values({
      campaignId: campaign.id,
      userId: user.id,
      role: "gm",
      permissions: defaultPermissions("gm"),
      status: "active",
    });

    const [starterMap] = await db
      .insert(maps)
      .values({
        campaignId: campaign.id,
        ownerId: user.id,
        name: "Cena inicial",
        description: "Mapa inicial da campanha. Edite, adicione paredes, tokens e iluminação.",
        width: 24,
        height: 16,
        layers: defaultLayers(),
        shapes: [],
        fog: defaultFog(),
        settings: { ...defaultMapSettings("square"), backgroundUrl: input.coverUrl ?? undefined },
        authorName: user.displayName,
        category: "generic",
      })
      .returning();
    await db.update(campaigns).set({ activeMapId: starterMap.id }).where(eq(campaigns.id, campaign.id));

    if (defaultSheet) {
      await db.insert(sheetTemplates).values({
        campaignId: campaign.id,
        ownerId: user.id,
        name: `Ficha — ${systemName}`,
        description: "Modelo inicial gerado a partir do sistema escolhido. Personalize livremente.",
        schema: defaultSheet,
      });
    }

    await logAudit({ actorId: user.id, action: "campaign.create", targetType: "campaign", targetId: campaign.id, metadata: { systemName } });
    return ok({ campaign: { ...campaign, settings: normalizeSettings(campaign.settings) }, mapId: starterMap.id }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
