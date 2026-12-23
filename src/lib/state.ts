/**
 * Builds the authoritative, role-filtered state for a table.
 * Every slice is filtered here so a player can never receive GM-only data,
 * even if they call the API directly.
 */
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  campaignMembers,
  characters,
  chatMessages,
  combatants,
  diceRolls,
  encounters,
  inventoryItems,
  items,
  journalEntries,
  maps,
  presence,
  roomEvents,
  scheduledEvents,
  sheetTemplates,
  snapshots,
  tokens,
  users,
} from "@/db/schema";
import type { CampaignAccess } from "@/lib/campaigns";
import { canSeeToken, isGm } from "@/lib/permissions";
import { latestCursor } from "@/lib/realtime";
import type { SessionUser } from "@/lib/auth/session";
import type {
  CharacterSummary,
  ChatMessageSummary,
  CombatantSummary,
  DiceHistoryEntry,
  EncounterSummary,
  InventoryEntry,
  JournalEntrySummary,
  MapSummary,
  MemberSummary,
  ScheduledEventSummary,
  TableState,
  TemplateSummary,
  TokenSummary,
} from "@/lib/tableTypes";
import { defaultPermissions, mergePermissions } from "@/lib/permissions";
import type { MapShape } from "@/lib/types";

/** Players must not learn about GM layers, secret doors or GM-only areas. */
export function filterShapesForPlayers(shapes: MapShape[]): MapShape[] {
  return shapes
    .filter((shape) => shape.layer !== "gm" && shape.layer !== "notes" && shape.kind !== "area")
    .filter((shape) => shape.kind !== "secretDoor")
    .map((shape) => ({ ...shape, secret: false }));
}

export async function buildTableState(access: CampaignAccess, actor: SessionUser): Promise<TableState> {
  const campaignId = access.campaign.id;
  const gm = isGm(access.actor);
  const actorLike = access.actor;

  const [memberRows, mapRows, tokenRows, characterRows, templateRows, journalRows, encounterRows, chatRows, eventRows, snapshotRows, cursor] =
    await Promise.all([
      db
        .select({ member: campaignMembers, user: users })
        .from(campaignMembers)
        .innerJoin(users, eq(users.id, campaignMembers.userId))
        .where(eq(campaignMembers.campaignId, campaignId)),
      db.select().from(maps).where(eq(maps.campaignId, campaignId)).orderBy(asc(maps.createdAt)),
      db.select().from(tokens).where(eq(tokens.campaignId, campaignId)),
      db.select().from(characters).where(eq(characters.campaignId, campaignId)).orderBy(asc(characters.createdAt)),
      db
        .select()
        .from(sheetTemplates)
        .where(or(eq(sheetTemplates.campaignId, campaignId), eq(sheetTemplates.isPublic, true))),
      db.select().from(journalEntries).where(eq(journalEntries.campaignId, campaignId)).orderBy(desc(journalEntries.updatedAt)),
      db.select().from(encounters).where(eq(encounters.campaignId, campaignId)).orderBy(desc(encounters.createdAt)),
      db.select().from(chatMessages).where(eq(chatMessages.campaignId, campaignId)).orderBy(desc(chatMessages.createdAt)).limit(120),
      gm ? db.select().from(scheduledEvents).where(eq(scheduledEvents.campaignId, campaignId)).orderBy(asc(scheduledEvents.triggerAt)) : Promise.resolve([]),
      gm
        ? db
            .select({ id: snapshots.id, label: snapshots.label, kind: snapshots.kind, sizeBytes: snapshots.sizeBytes, createdAt: snapshots.createdAt })
            .from(snapshots)
            .where(eq(snapshots.campaignId, campaignId))
            .orderBy(desc(snapshots.createdAt))
            .limit(15)
        : Promise.resolve([]),
      latestCursor(campaignId),
    ]);

  const encounterIds = encounterRows.map((e) => e.id);
  const combatantRows = encounterIds.length
    ? await db.select().from(combatants).where(inArray(combatants.encounterId, encounterIds)).orderBy(desc(combatants.initiative), asc(combatants.sortIndex))
    : [];

  const visibleCharacters = characterRows.filter((character) => gm || character.ownerId === actor.id || !character.isPrivate);
  const characterIds = visibleCharacters.map((c) => c.id);

  const inventoryRows = characterIds.length
    ? await db
        .select({ entry: inventoryItems, item: items })
        .from(inventoryItems)
        .innerJoin(items, eq(items.id, inventoryItems.itemId))
        .where(inArray(inventoryItems.characterId, characterIds))
    : [];

  const diceRows = await db
    .select({ roll: diceRolls, displayName: users.displayName })
    .from(diceRolls)
    .leftJoin(users, eq(users.id, diceRolls.userId))
    .where(eq(diceRolls.campaignId, campaignId))
    .orderBy(desc(diceRolls.createdAt))
    .limit(60);

  const onlineRows = await db
    .select({ userId: presence.userId })
    .from(presence)
    .where(and(eq(presence.campaignId, campaignId), sql`${presence.lastSeenAt} > now() - interval '45 seconds'`));

  const mapsFiltered: MapSummary[] = mapRows.map((map) => ({
    id: map.id,
    name: map.name,
    description: map.description,
    width: map.width,
    height: map.height,
    layers: map.layers,
    shapes: gm ? map.shapes : filterShapesForPlayers(map.shapes),
    fog: gm ? map.fog : { ...map.fog, mode: map.fog.mode },
    settings: map.settings,
    category: map.category,
    tags: map.tags,
    version: map.version,
    updatedAt: map.updatedAt.toISOString(),
  }));

  const tokensFiltered: TokenSummary[] = tokenRows
    .filter((token) => canSeeToken(actorLike, token))
    .map((token) => ({
      id: token.id,
      mapId: token.mapId,
      characterId: token.characterId,
      ownerId: token.ownerId,
      name: token.name,
      kind: token.kind,
      imageUrl: token.imageUrl,
      color: token.color,
      x: token.x,
      y: token.y,
      size: token.size,
      rotation: token.rotation,
      vision: token.vision,
      bars: token.bars,
      conditions: token.conditions,
      ai: gm ? (token.ai as Record<string, unknown>) : {},
      permissions: token.permissions,
      hiddenFromPlayers: token.hiddenFromPlayers,
    }));

  const members: MemberSummary[] = memberRows.map(({ member, user }) => ({
    userId: user.id,
    displayName: user.displayName,
    handle: user.handle,
    avatarUrl: user.avatarUrl,
    role: member.role,
    status: member.status,
    characterId: member.characterId,
    permissions: mergePermissions(defaultPermissions(member.role), member.permissions),
    joinedAt: member.joinedAt.toISOString(),
    isOwner: user.id === access.campaign.ownerId,
  }));
  if (access.campaign.ownerId === actor.id && !members.some((m) => m.userId === actor.id)) {
    members.push({
      userId: actor.id,
      displayName: actor.displayName,
      handle: actor.handle,
      avatarUrl: actor.avatarUrl,
      role: "gm",
      status: "active",
      characterId: null,
      permissions: defaultPermissions("gm"),
      joinedAt: access.campaign.createdAt.toISOString(),
      isOwner: true,
    });
  }

  const charactersFiltered: CharacterSummary[] = visibleCharacters.map((character) => ({
    id: character.id,
    ownerId: character.ownerId,
    templateId: character.templateId,
    name: character.name,
    kind: character.kind,
    imageUrl: character.imageUrl,
    data: character.data,
    lockedFields: character.lockedFields,
    notes: character.notes,
    isPrivate: character.isPrivate,
    updatedAt: character.updatedAt.toISOString(),
  }));

  const templates: TemplateSummary[] = templateRows.map((template) => ({
    id: template.id,
    name: template.name,
    description: template.description,
    schema: template.schema,
    isPublic: template.isPublic,
  }));

  const inventory: InventoryEntry[] = inventoryRows.map(({ entry, item }) => ({
    id: entry.id,
    characterId: entry.characterId,
    itemId: entry.itemId,
    name: item.name,
    category: item.category,
    description: item.description,
    quantity: entry.quantity,
    weight: item.weight,
    volume: item.volume,
    containerId: entry.containerId,
    equipped: entry.equipped,
    data: item.data,
  }));

  const journal: JournalEntrySummary[] = journalRows
    .filter((entry) => gm || (entry.visibility !== "gm" && entry.kind !== "secret"))
    .map((entry) => ({
      id: entry.id,
      authorId: entry.authorId,
      title: entry.title,
      body: entry.body,
      kind: entry.kind,
      visibility: entry.visibility,
      tags: entry.tags,
      pinned: entry.pinned,
      imageUrl: entry.imageUrl,
      updatedAt: entry.updatedAt.toISOString(),
    }));

  const encountersFiltered: EncounterSummary[] = encounterRows.map((encounter) => ({
    id: encounter.id,
    mapId: encounter.mapId,
    name: encounter.name,
    round: encounter.round,
    turnIndex: encounter.turnIndex,
    isActive: encounter.isActive,
  }));

  const combatantsFiltered: CombatantSummary[] = combatantRows
    .filter((combatant) => gm || combatant.isVisible)
    .map((combatant) => ({
      id: combatant.id,
      encounterId: combatant.encounterId,
      tokenId: combatant.tokenId,
      name: combatant.name,
      initiative: combatant.initiative,
      hp: combatant.hp,
      maxHp: combatant.maxHp,
      ac: combatant.ac,
      conditions: combatant.conditions,
      notes: combatant.notes,
      isVisible: combatant.isVisible,
      sortIndex: combatant.sortIndex,
    }));

  const dice: DiceHistoryEntry[] = diceRows
    .filter(({ roll }) => {
      if (roll.mode === "gm") return gm;
      if (roll.mode === "private") return gm || roll.userId === actor.id;
      return true;
    })
    .map(({ roll, displayName }) => ({
      id: roll.id,
      userId: roll.userId,
      displayName: displayName ?? "Alguém",
      formula: roll.formula,
      label: roll.label,
      mode: roll.mode,
      result: roll.result,
      createdAt: roll.createdAt.toISOString(),
    }));

  const chat: ChatMessageSummary[] = chatRows
    .filter((message) => {
      if (message.channel === "gm") return gm;
      if (message.channel === "direct") {
        return message.userId === actor.id || message.recipientId === actor.id || gm;
      }
      return true;
    })
    .map((message) => ({
      id: message.id,
      userId: message.userId,
      displayName: String((message.meta as Record<string, unknown>).authorName ?? "Anônimo"),
      channel: message.channel,
      recipientId: message.recipientId,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
    }))
    .reverse();

  const scheduled: ScheduledEventSummary[] = eventRows.map((event) => ({
    id: event.id,
    title: event.title,
    description: event.description,
    kind: event.kind,
    triggerAt: event.triggerAt ? event.triggerAt.toISOString() : null,
    executedAt: event.executedAt ? event.executedAt.toISOString() : null,
  }));

  const state: TableState = {
    campaign: {
      id: access.campaign.id,
      ownerId: access.campaign.ownerId,
      name: access.campaign.name,
      description: access.campaign.description,
      coverUrl: access.campaign.coverUrl,
      systemName: access.campaign.systemName,
      visibility: access.campaign.visibility,
      maxPlayers: access.campaign.maxPlayers,
      activeMapId: access.campaign.activeMapId,
      settings: access.campaign.settings,
      createdAt: access.campaign.createdAt.toISOString(),
    },
    me: {
      userId: actor.id,
      displayName: actor.displayName,
      role: access.actor.role,
      globalRole: actor.role,
      permissions: access.actor.permissions,
      characterId: access.actor.characterId ?? null,
      isMember: access.isMember,
    },
    members,
    maps: mapsFiltered,
    tokens: tokensFiltered,
    characters: charactersFiltered,
    templates,
    inventory,
    journal,
    encounters: encountersFiltered,
    combatants: combatantsFiltered,
    dice,
    chat,
    scheduledEvents: scheduled,
    snapshots: snapshotRows.map((row) => ({
      id: row.id,
      label: row.label,
      kind: row.kind,
      sizeBytes: row.sizeBytes,
      createdAt: row.createdAt.toISOString(),
    })),
    online: Array.from(new Set(onlineRows.map((row) => row.userId))),
    cursor,
    serverTime: new Date().toISOString(),
  };

  return state;
}

/** Slices the client can refresh independently after a realtime event. */
export const STATE_SLICES = [
  "all",
  "map",
  "tokens",
  "chat",
  "dice",
  "combat",
  "characters",
  "journal",
  "members",
  "events",
] as const;

export type StateSlice = (typeof STATE_SLICES)[number];

export async function roomEventTail(campaignId: string, limit = 40) {
  return db.select().from(roomEvents).where(eq(roomEvents.campaignId, campaignId)).orderBy(desc(roomEvents.id)).limit(limit);
}
