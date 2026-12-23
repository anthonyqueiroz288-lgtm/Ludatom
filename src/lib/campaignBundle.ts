/**
 * Campaign portability: export/import bundles and version snapshots.
 * A bundle is a plain JSON document — no binary blobs, no secrets.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  campaignMembers,
  campaigns,
  characters,
  combatants,
  encounters,
  inventoryItems,
  items,
  journalEntries,
  maps,
  scheduledEvents,
  sheetTemplates,
  snapshots,
  tokens,
} from "@/db/schema";
import { normalizeSettings } from "@/lib/campaigns";
import type { CampaignRow } from "@/lib/campaigns";
import { newId } from "@/lib/utils";

export const BUNDLE_VERSION = 1;

export interface CampaignBundle {
  format: "ludatom-campaign";
  version: number;
  exportedAt: string;
  campaign: {
    name: string;
    description: string;
    systemName: string;
    coverUrl: string | null;
    settings: unknown;
    maxPlayers: number;
    visibility: "private" | "public";
  };
  maps: Array<Record<string, unknown>>;
  tokens: Array<Record<string, unknown>>;
  templates: Array<Record<string, unknown>>;
  characters: Array<Record<string, unknown>>;
  items: Array<Record<string, unknown>>;
  inventory: Array<Record<string, unknown>>;
  journal: Array<Record<string, unknown>>;
  encounters: Array<Record<string, unknown>>;
  combatants: Array<Record<string, unknown>>;
  scheduledEvents: Array<Record<string, unknown>>;
}

function strip<T extends Record<string, unknown>>(row: T, omit: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!omit.includes(key)) out[key] = value;
  }
  return out;
}

export async function buildCampaignBundle(campaign: CampaignRow): Promise<CampaignBundle> {
  const campaignId = campaign.id;
  const [mapRows, tokenRows, templateRows, characterRows, itemRows, journalRows, encounterRows, eventRows] = await Promise.all([
    db.select().from(maps).where(eq(maps.campaignId, campaignId)),
    db.select().from(tokens).where(eq(tokens.campaignId, campaignId)),
    db.select().from(sheetTemplates).where(eq(sheetTemplates.campaignId, campaignId)),
    db.select().from(characters).where(eq(characters.campaignId, campaignId)),
    db.select().from(items).where(eq(items.campaignId, campaignId)),
    db.select().from(journalEntries).where(eq(journalEntries.campaignId, campaignId)),
    db.select().from(encounters).where(eq(encounters.campaignId, campaignId)),
    db.select().from(scheduledEvents).where(eq(scheduledEvents.campaignId, campaignId)),
  ]);

  const characterIds = characterRows.map((c) => c.id);
  const inventoryRows = characterIds.length
    ? await db.select().from(inventoryItems).where(inArray(inventoryItems.characterId, characterIds))
    : [];
  const encounterIds = encounterRows.map((e) => e.id);
  const combatantRows = encounterIds.length
    ? await db.select().from(combatants).where(inArray(combatants.encounterId, encounterIds))
    : [];

  return {
    format: "ludatom-campaign",
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    campaign: {
      name: campaign.name,
      description: campaign.description,
      systemName: campaign.systemName,
      coverUrl: campaign.coverUrl,
      settings: normalizeSettings(campaign.settings),
      maxPlayers: campaign.maxPlayers,
      visibility: campaign.visibility,
    },
    maps: mapRows.map((m) => strip(m as unknown as Record<string, unknown>, ["createdAt", "updatedAt"])),
    tokens: tokenRows.map((t) => strip(t as unknown as Record<string, unknown>, ["createdAt", "updatedAt"])),
    templates: templateRows.map((t) => strip(t as unknown as Record<string, unknown>, ["createdAt", "updatedAt"])),
    characters: characterRows.map((c) => strip(c as unknown as Record<string, unknown>, ["createdAt", "updatedAt"])),
    items: itemRows.map((i) => strip(i as unknown as Record<string, unknown>, ["createdAt"])),
    inventory: inventoryRows.map((i) => strip(i as unknown as Record<string, unknown>, ["createdAt"])),
    journal: journalRows.map((j) => strip(j as unknown as Record<string, unknown>, ["createdAt", "updatedAt"])),
    encounters: encounterRows.map((e) => strip(e as unknown as Record<string, unknown>, ["createdAt", "updatedAt"])),
    combatants: combatantRows.map((c) => strip(c as unknown as Record<string, unknown>, ["id"])),
    scheduledEvents: eventRows.map((e) => strip(e as unknown as Record<string, unknown>, ["createdAt", "executedAt"])),
  };
}

export interface ImportResult {
  campaignId: string;
  counts: Record<string, number>;
}

/**
 * Import a bundle as a NEW campaign owned by `ownerId`.
 * Every row is remapped to fresh ids so imported content never collides with
 * existing campaigns (or leaks membership).
 */
export async function importCampaignBundle(raw: unknown, ownerId: string): Promise<ImportResult> {
  const bundle = raw as Partial<CampaignBundle>;
  if (!bundle || bundle.format !== "ludatom-campaign") throw new Error("Formato de arquivo inválido.");
  if (typeof bundle.version !== "number" || bundle.version > BUNDLE_VERSION) {
    throw new Error("Versão de arquivo não suportada por esta instalação.");
  }
  const camp = bundle.campaign;
  if (!camp || typeof camp.name !== "string") throw new Error("Arquivo sem dados de campanha.");

  const [created] = await db
    .insert(campaigns)
    .values({
      ownerId,
      name: `${camp.name}`.slice(0, 90),
      description: typeof camp.description === "string" ? camp.description.slice(0, 2000) : "",
      systemName: typeof camp.systemName === "string" ? camp.systemName.slice(0, 60) : "Sistema próprio",
      coverUrl: typeof camp.coverUrl === "string" ? camp.coverUrl.slice(0, 500) : null,
      settings: normalizeSettings(camp.settings),
      maxPlayers: Math.min(20, Math.max(1, Number(camp.maxPlayers) || 20)),
      visibility: camp.visibility === "public" ? "public" : "private",
    })
    .returning();

  await db.insert(campaignMembers).values({
    campaignId: created.id,
    userId: ownerId,
    role: "gm",
    permissions: {
      moveOwnTokens: true,
      editOwnSheets: true,
      useDice: true,
      useChat: true,
      useVoice: true,
      drawMaps: true,
      controlNpcs: true,
      revealFog: true,
      manageCombat: true,
      useGmTools: true,
      invitePlayers: true,
    },
  });

  const mapIdMap = new Map<string, string>();
  for (const rawMap of bundle.maps ?? []) {
    const row = rawMap as Record<string, unknown>;
    const id = newId();
    if (typeof row.id === "string") mapIdMap.set(row.id, id);
    await db.insert(maps).values({
      id,
      campaignId: created.id,
      ownerId,
      name: String(row.name ?? "Mapa importado").slice(0, 90),
      description: String(row.description ?? "").slice(0, 2000),
      width: Number(row.width) || 24,
      height: Number(row.height) || 16,
      layers: (row.layers as never) ?? [],
      shapes: (row.shapes as never) ?? [],
      fog: (row.fog as never) ?? { enabled: false, mode: "manual", revealed: [], shared: true },
      settings: (row.settings as never) ?? {
        gridType: "square",
        gridSize: 70,
        showGrid: true,
        wallsBlockMovement: false,
        diagonalCost: 1,
      },
      scene3d: (row.scene3d as never) ?? {},
      tags: (row.tags as never) ?? [],
      category: String(row.category ?? "generic").slice(0, 40),
    });
  }

  const templateIdMap = new Map<string, string>();
  for (const rawTemplate of bundle.templates ?? []) {
    const row = rawTemplate as Record<string, unknown>;
    const id = newId();
    if (typeof row.id === "string") templateIdMap.set(row.id, id);
    await db.insert(sheetTemplates).values({
      id,
      campaignId: created.id,
      ownerId,
      name: String(row.name ?? "Ficha importada").slice(0, 90),
      description: String(row.description ?? "").slice(0, 1000),
      schema: (row.schema as never) ?? { sections: [] },
      isPublic: false,
    });
  }

  const characterIdMap = new Map<string, string>();
  for (const rawCharacter of bundle.characters ?? []) {
    const row = rawCharacter as Record<string, unknown>;
    const id = newId();
    if (typeof row.id === "string") characterIdMap.set(row.id, id);
    await db.insert(characters).values({
      id,
      campaignId: created.id,
      ownerId,
      templateId: typeof row.templateId === "string" ? (templateIdMap.get(row.templateId) ?? null) : null,
      name: String(row.name ?? "Personagem importado").slice(0, 90),
      kind: (row.kind as never) ?? "npc",
      imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
      data: (row.data as never) ?? {},
      lockedFields: (row.lockedFields as never) ?? [],
      notes: String(row.notes ?? "").slice(0, 20000),
    });
  }

  const itemIdMap = new Map<string, string>();
  for (const rawItem of bundle.items ?? []) {
    const row = rawItem as Record<string, unknown>;
    const id = newId();
    if (typeof row.id === "string") itemIdMap.set(row.id, id);
    await db.insert(items).values({
      id,
      campaignId: created.id,
      ownerId,
      name: String(row.name ?? "Item importado").slice(0, 90),
      category: String(row.category ?? "misc").slice(0, 40),
      description: String(row.description ?? "").slice(0, 2000),
      weight: Number(row.weight) || 0,
      volume: Number(row.volume) || 0,
      capacity: Number(row.capacity) || 0,
      isContainer: Boolean(row.isContainer),
      imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
      data: (row.data as never) ?? {},
    });
  }

  const inventoryIdMap = new Map<string, string>();
  for (const rawInv of bundle.inventory ?? []) {
    const row = rawInv as Record<string, unknown>;
    const newCharacterId = typeof row.characterId === "string" ? characterIdMap.get(row.characterId) : undefined;
    const newItemId = typeof row.itemId === "string" ? itemIdMap.get(row.itemId) : undefined;
    if (!newCharacterId || !newItemId) continue;
    const id = newId();
    if (typeof row.id === "string") inventoryIdMap.set(row.id, id);
    await db.insert(inventoryItems).values({
      id,
      characterId: newCharacterId,
      itemId: newItemId,
      quantity: Number(row.quantity) || 1,
      containerId: typeof row.containerId === "string" ? (inventoryIdMap.get(row.containerId) ?? null) : null,
      equipped: Boolean(row.equipped),
      notes: typeof row.notes === "string" ? row.notes.slice(0, 2000) : null,
    });
  }

  for (const rawToken of bundle.tokens ?? []) {
    const row = rawToken as Record<string, unknown>;
    const newMapId = typeof row.mapId === "string" ? mapIdMap.get(row.mapId) : undefined;
    if (!newMapId) continue;
    await db.insert(tokens).values({
      campaignId: created.id,
      mapId: newMapId,
      characterId: typeof row.characterId === "string" ? (characterIdMap.get(row.characterId) ?? null) : null,
      ownerId,
      name: String(row.name ?? "Token").slice(0, 80),
      kind: (row.kind as never) ?? "npc",
      imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
      color: String(row.color ?? "#c9a227").slice(0, 20),
      x: Number(row.x) || 1,
      y: Number(row.y) || 1,
      size: Number(row.size) || 1,
      rotation: Number(row.rotation) || 0,
      layer: "tokens",
      zIndex: Number(row.zIndex) || 0,
      vision: (row.vision as never) ?? { radius: 8, enabled: true, darkvision: 0, dim: 3, bright: 7 },
      bars: (row.bars as never) ?? {},
      conditions: (row.conditions as never) ?? [],
      ai: (row.ai as never) ?? {},
      permissions: (row.permissions as never) ?? { move: "owner", view: "all" },
      hiddenFromPlayers: Boolean(row.hiddenFromPlayers),
    });
  }

  for (const rawJournal of bundle.journal ?? []) {
    const row = rawJournal as Record<string, unknown>;
    await db.insert(journalEntries).values({
      campaignId: created.id,
      authorId: ownerId,
      title: String(row.title ?? "Nota importada").slice(0, 140),
      body: String(row.body ?? "").slice(0, 100000),
      kind: (row.kind as never) ?? "note",
      visibility: (row.visibility as never) ?? "gm",
      tags: (row.tags as never) ?? [],
      pinned: Boolean(row.pinned),
      imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
    });
  }

  const encounterIdMap = new Map<string, string>();
  const rawEncounters = bundle.encounters ?? [];
  for (const rawEncounter of rawEncounters) {
    const row = rawEncounter as Record<string, unknown>;
    const id = newId();
    if (typeof row.id === "string") encounterIdMap.set(row.id, id);
    await db.insert(encounters).values({
      id,
      campaignId: created.id,
      mapId: typeof row.mapId === "string" ? (mapIdMap.get(row.mapId) ?? null) : null,
      name: String(row.name ?? "Encontro").slice(0, 90),
      round: Number(row.round) || 0,
      turnIndex: Number(row.turnIndex) || 0,
      isActive: false,
      settings: (row.settings as never) ?? {},
    });
  }
  let combatantCount = 0;
  for (const rawCombatant of bundle.combatants ?? []) {
    const row = rawCombatant as Record<string, unknown>;
    const newEncounterId = typeof row.encounterId === "string" ? encounterIdMap.get(row.encounterId) : undefined;
    if (!newEncounterId) continue;
    await db.insert(combatants).values({
      encounterId: newEncounterId,
      tokenId: null,
      name: String(row.name ?? "Combatente").slice(0, 90),
      initiative: Number(row.initiative) || 0,
      hp: Number(row.hp) || 0,
      maxHp: Number(row.maxHp) || 0,
      ac: typeof row.ac === "number" ? row.ac : null,
      conditions: (row.conditions as never) ?? [],
      notes: typeof row.notes === "string" ? row.notes.slice(0, 2000) : null,
      isVisible: row.isVisible === undefined ? true : Boolean(row.isVisible),
      sortIndex: Number(row.sortIndex) || combatantCount,
    });
    combatantCount += 1;
  }

  for (const rawEvent of bundle.scheduledEvents ?? []) {
    const row = rawEvent as Record<string, unknown>;
    await db.insert(scheduledEvents).values({
      campaignId: created.id,
      title: String(row.title ?? "Evento").slice(0, 140),
      description: String(row.description ?? "").slice(0, 2000),
      kind: (row.kind as never) ?? "message",
      triggerAt: null,
      payload: (row.payload as never) ?? {},
      createdBy: ownerId,
    });
  }

  return {
    campaignId: created.id,
    counts: {
      maps: (bundle.maps ?? []).length,
      tokens: (bundle.tokens ?? []).length,
      characters: (bundle.characters ?? []).length,
      journal: (bundle.journal ?? []).length,
      items: (bundle.items ?? []).length,
      encounters: (bundle.encounters ?? []).length,
      combatants: combatantCount,
    },
  };
}

/** Latest N snapshots for a campaign (metadata only). */
export async function listSnapshots(campaignId: string, limit = 20) {
  return db
    .select({ id: snapshots.id, label: snapshots.label, kind: snapshots.kind, sizeBytes: snapshots.sizeBytes, createdAt: snapshots.createdAt })
    .from(snapshots)
    .where(eq(snapshots.campaignId, campaignId))
    .orderBy(asc(snapshots.createdAt))
    .limit(limit);
}
