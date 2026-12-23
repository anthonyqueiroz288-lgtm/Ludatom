/** Play-level commands: characters, sheets, inventory, combat, journal, GM tools, members, snapshots. */
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  campaignInvites,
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
  users,
} from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/session";
import type { CampaignAccess } from "@/lib/campaigns";
import { normalizeSettings } from "@/lib/campaigns";
import { buildCampaignBundle } from "@/lib/campaignBundle";
import type { CampaignBundle } from "@/lib/campaignBundle";
import { defaultPermissions, canEditCharacter, canInvite, isGm } from "@/lib/permissions";
import { publishEvent } from "@/lib/realtime";
import { shortCode } from "@/lib/server/crypto";
import { loadToken, requirePermission } from "./session";
import type { Command } from "./schemas";
import type { SheetData, SheetSchema } from "@/lib/types";

type Handler<T extends Command["type"]> = (
  access: CampaignAccess,
  actor: SessionUser,
  command: Extract<Command, { type: T }>,
) => Promise<Record<string, unknown>>;

type CharacterRow = typeof characters.$inferSelect;

async function loadCharacter(access: CampaignAccess, characterId: string): Promise<CharacterRow> {
  const [row] = await db.select().from(characters).where(eq(characters.id, characterId)).limit(1);
  if (!row) throw new HttpError(404, "Personagem não encontrado.");
  if (row.campaignId !== access.campaign.id) throw new HttpError(403, "Personagem pertence a outra campanha.");
  return row;
}

function defaultsForTemplate(schema: SheetSchema | null | undefined): SheetData {
  const data: SheetData = {};
  if (!schema) return data;
  for (const section of schema.sections) {
    for (const field of section.fields) {
      if (field.defaultValue !== undefined) data[field.id] = field.defaultValue;
      else if (field.type === "list") data[field.id] = [];
      else if (field.type === "checkbox") data[field.id] = false;
      else data[field.id] = "";
    }
  }
  return data;
}

/* ---------------------------- characters ---------------------------- */

export const characterCreate: Handler<"character.create"> = async (access, actor, command) => {
  const gm = isGm(access.actor);
  requirePermission(gm || access.actor.permissions.editOwnSheets, "Você não pode criar fichas nesta mesa.");
  const ownerId = command.ownerId && command.ownerId !== actor.id ? command.ownerId : actor.id;
  if (ownerId !== actor.id) requirePermission(gm, "Somente o mestre cria fichas para outros jogadores.");

  let data: SheetData = { ...(command.data ?? {}) };
  if (command.templateId) {
    const [template] = await db.select().from(sheetTemplates).where(eq(sheetTemplates.id, command.templateId)).limit(1);
    if (!template || (template.campaignId !== access.campaign.id && !template.isPublic)) {
      throw new HttpError(400, "Modelo de ficha inválido.");
    }
    data = { ...defaultsForTemplate(template.schema), ...data };
  }

  const [character] = await db
    .insert(characters)
    .values({
      campaignId: access.campaign.id,
      ownerId,
      templateId: command.templateId ?? null,
      name: command.name,
      kind: command.kind,
      imageUrl: command.imageUrl ?? null,
      data,
    })
    .returning();

  if (ownerId === actor.id && access.membership && !access.membership.characterId) {
    await db.update(campaignMembers).set({ characterId: character.id }).where(eq(campaignMembers.id, access.membership.id));
  }

  await publishEvent({
    campaignId: access.campaign.id,
    type: "character.updated",
    payload: { characterId: character.id, action: "created" },
    actorId: actor.id,
  });
  return { characterId: character.id };
};

export const characterUpdate: Handler<"character.update"> = async (access, actor, command) => {
  const character = await loadCharacter(access, command.characterId);
  requirePermission(canEditCharacter(access.actor, character.ownerId), "Sem permissão para editar esta ficha.");
  const gm = isGm(access.actor);
  const patch = command.patch;

  if (!gm && (patch.ownerId !== undefined || patch.lockedFields !== undefined)) {
    throw new HttpError(403, "Somente o mestre altera dono ou campos bloqueados.");
  }

  let nextData = character.data;
  if (patch.data) {
    const merged: SheetData = { ...character.data };
    for (const [key, value] of Object.entries(patch.data)) {
      if (!gm && character.lockedFields.includes(key)) continue;
      merged[key] = value;
    }
    nextData = merged;
  }

  await db
    .update(characters)
    .set({
      name: patch.name ?? character.name,
      kind: patch.kind ?? character.kind,
      imageUrl: patch.imageUrl === undefined ? character.imageUrl : patch.imageUrl,
      data: nextData,
      notes: patch.notes ?? character.notes,
      lockedFields: patch.lockedFields ?? character.lockedFields,
      isPrivate: patch.isPrivate ?? character.isPrivate,
      templateId: patch.templateId === undefined ? character.templateId : patch.templateId,
      ownerId: patch.ownerId === undefined ? character.ownerId : patch.ownerId,
      updatedAt: new Date(),
    })
    .where(eq(characters.id, character.id));

  await publishEvent({
    campaignId: access.campaign.id,
    type: "character.updated",
    payload: { characterId: character.id, action: "updated", gmOnly: character.isPrivate },
    actorId: actor.id,
  });
  return { characterId: character.id };
};

export const characterDelete: Handler<"character.delete"> = async (access, actor, command) => {
  const character = await loadCharacter(access, command.characterId);
  requirePermission(isGm(access.actor) || character.ownerId === actor.id, "Sem permissão para excluir esta ficha.");
  await db.update(tokens).set({ characterId: null }).where(eq(tokens.characterId, character.id));
  await db.update(campaignMembers).set({ characterId: null }).where(eq(campaignMembers.characterId, character.id));
  await db.delete(characters).where(eq(characters.id, character.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "character.updated",
    payload: { characterId: character.id, action: "deleted" },
    actorId: actor.id,
  });
  return { deleted: character.id };
};

export const templateSave: Handler<"template.save"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre edita modelos de ficha.");
  if (command.id) {
    const [existing] = await db.select().from(sheetTemplates).where(eq(sheetTemplates.id, command.id)).limit(1);
    if (!existing) throw new HttpError(404, "Modelo não encontrado.");
    if (existing.campaignId !== access.campaign.id) throw new HttpError(403, "Modelo pertence a outra campanha.");
    await db
      .update(sheetTemplates)
      .set({
        name: command.name,
        description: command.description ?? existing.description,
        schema: command.schema,
        isPublic: command.isPublic ?? existing.isPublic,
        updatedAt: new Date(),
      })
      .where(eq(sheetTemplates.id, existing.id));
    return { templateId: existing.id };
  }
  const [created] = await db
    .insert(sheetTemplates)
    .values({
      campaignId: access.campaign.id,
      ownerId: actor.id,
      name: command.name,
      description: command.description ?? "",
      schema: command.schema,
      isPublic: command.isPublic ?? false,
    })
    .returning();
  return { templateId: created.id };
};

export const templateDelete: Handler<"template.delete"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre remove modelos.");
  const [existing] = await db.select().from(sheetTemplates).where(eq(sheetTemplates.id, command.id)).limit(1);
  if (!existing) throw new HttpError(404, "Modelo não encontrado.");
  if (existing.campaignId !== access.campaign.id) throw new HttpError(403, "Modelo pertence a outra campanha.");
  await db.update(characters).set({ templateId: null }).where(eq(characters.templateId, existing.id));
  await db.delete(sheetTemplates).where(eq(sheetTemplates.id, existing.id));
  return { deleted: existing.id };
};

/* ---------------------------- inventory ----------------------------- */

export const inventoryAdd: Handler<"inventory.add"> = async (access, actor, command) => {
  const character = await loadCharacter(access, command.characterId);
  requirePermission(canEditCharacter(access.actor, character.ownerId), "Sem permissão para alterar este inventário.");
  const [item] = await db
    .insert(items)
    .values({
      campaignId: access.campaign.id,
      ownerId: actor.id,
      name: command.name,
      category: command.category ?? "misc",
      description: command.description ?? "",
      weight: command.weight ?? 0,
      volume: command.volume ?? 0,
      data: command.data ?? {},
    })
    .returning();
  const [entry] = await db
    .insert(inventoryItems)
    .values({
      characterId: character.id,
      itemId: item.id,
      quantity: command.quantity ?? 1,
      containerId: command.containerId ?? null,
      equipped: command.equipped ?? false,
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "inventory.updated",
    payload: { characterId: character.id, gmOnly: character.isPrivate },
    actorId: actor.id,
  });
  return { inventoryItemId: entry.id, itemId: item.id };
};

async function loadInventoryEntry(access: CampaignAccess, inventoryItemId: string) {
  const [row] = await db
    .select({ entry: inventoryItems, character: characters })
    .from(inventoryItems)
    .innerJoin(characters, eq(characters.id, inventoryItems.characterId))
    .where(eq(inventoryItems.id, inventoryItemId))
    .limit(1);
  if (!row) throw new HttpError(404, "Item de inventário não encontrado.");
  if (row.character.campaignId !== access.campaign.id) throw new HttpError(403, "Item pertence a outra campanha.");
  return row;
}

export const inventoryUpdate: Handler<"inventory.update"> = async (access, actor, command) => {
  const { entry, character } = await loadInventoryEntry(access, command.inventoryItemId);
  requirePermission(canEditCharacter(access.actor, character.ownerId), "Sem permissão para alterar este inventário.");
  const quantity = command.quantity ?? entry.quantity;
  if (quantity <= 0) {
    await db.delete(inventoryItems).where(eq(inventoryItems.id, entry.id));
  } else {
    await db
      .update(inventoryItems)
      .set({
        quantity,
        equipped: command.equipped ?? entry.equipped,
        containerId: command.containerId === undefined ? entry.containerId : command.containerId,
      })
      .where(eq(inventoryItems.id, entry.id));
  }
  await publishEvent({
    campaignId: access.campaign.id,
    type: "inventory.updated",
    payload: { characterId: character.id, gmOnly: character.isPrivate },
    actorId: actor.id,
  });
  return { inventoryItemId: entry.id, quantity };
};

export const inventoryRemove: Handler<"inventory.remove"> = async (access, actor, command) => {
  const { entry, character } = await loadInventoryEntry(access, command.inventoryItemId);
  requirePermission(canEditCharacter(access.actor, character.ownerId), "Sem permissão para alterar este inventário.");
  await db.update(inventoryItems).set({ containerId: null }).where(eq(inventoryItems.containerId, entry.id));
  await db.delete(inventoryItems).where(eq(inventoryItems.id, entry.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "inventory.updated",
    payload: { characterId: character.id, gmOnly: character.isPrivate },
    actorId: actor.id,
  });
  return { deleted: entry.id };
};

export const inventoryTransfer: Handler<"inventory.transfer"> = async (access, actor, command) => {
  const { entry, character } = await loadInventoryEntry(access, command.inventoryItemId);
  const target = await loadCharacter(access, command.toCharacterId);
  requirePermission(
    isGm(access.actor) || character.ownerId === actor.id || target.ownerId === actor.id,
    "Sem permissão para transferir este item.",
  );
  const quantity = Math.min(command.quantity ?? entry.quantity, entry.quantity);
  if (quantity <= 0) throw new HttpError(400, "Quantidade inválida.");
  if (quantity === entry.quantity) {
    await db
      .update(inventoryItems)
      .set({ characterId: target.id, containerId: null })
      .where(eq(inventoryItems.id, entry.id));
  } else {
    await db.update(inventoryItems).set({ quantity: entry.quantity - quantity }).where(eq(inventoryItems.id, entry.id));
    await db.insert(inventoryItems).values({ characterId: target.id, itemId: entry.itemId, quantity, equipped: false });
  }
  await publishEvent({
    campaignId: access.campaign.id,
    type: "inventory.updated",
    payload: { characterId: target.id },
    actorId: actor.id,
  });
  return { moved: quantity, toCharacterId: target.id };
};

/* ------------------------------ combat ------------------------------ */

export const combatStart: Handler<"combat.start"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor) || access.actor.permissions.manageCombat, "Sem permissão para gerenciar combate.");
  const [encounter] = await db
    .insert(encounters)
    .values({
      campaignId: access.campaign.id,
      mapId: command.mapId ?? access.campaign.activeMapId ?? null,
      name: command.name,
      round: 1,
      turnIndex: 0,
      isActive: true,
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "combat.updated",
    payload: { encounterId: encounter.id, action: "started" },
    actorId: actor.id,
  });
  return { encounterId: encounter.id };
};

async function loadEncounter(access: CampaignAccess, encounterId: string) {
  const [encounter] = await db.select().from(encounters).where(eq(encounters.id, encounterId)).limit(1);
  if (!encounter) throw new HttpError(404, "Encontro não encontrado.");
  if (encounter.campaignId !== access.campaign.id) throw new HttpError(403, "Encontro pertence a outra campanha.");
  return encounter;
}

export const combatAdd: Handler<"combat.add"> = async (access, actor, command) => {
  const encounter = await loadEncounter(access, command.encounterId);
  requirePermission(isGm(access.actor) || access.actor.permissions.manageCombat, "Sem permissão para gerenciar combate.");
  let name = command.name;
  let hp = command.hp ?? 0;
  let maxHp = command.maxHp ?? 0;
  let initiative = command.initiative;
  if (command.tokenId) {
    const token = await loadToken(access, command.tokenId);
    name = name || token.name;
    hp = command.hp ?? token.bars.hp ?? 0;
    maxHp = command.maxHp ?? token.bars.maxHp ?? 0;
  }
  const existing = await db.select().from(combatants).where(eq(combatants.encounterId, encounter.id));
  const [combatant] = await db
    .insert(combatants)
    .values({
      encounterId: encounter.id,
      tokenId: command.tokenId ?? null,
      name,
      initiative: initiative ?? 0,
      hp,
      maxHp,
      ac: command.ac ?? null,
      isVisible: command.isVisible ?? true,
      sortIndex: existing.length,
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "combat.updated",
    payload: { encounterId: encounter.id, action: "combatant-added", gmOnly: !combatant.isVisible },
    actorId: actor.id,
  });
  return { combatantId: combatant.id };
};

export const combatUpdate: Handler<"combat.update"> = async (access, actor, command) => {
  const [combatant] = await db.select().from(combatants).where(eq(combatants.id, command.combatantId)).limit(1);
  if (!combatant) throw new HttpError(404, "Combatente não encontrado.");
  const encounter = await loadEncounter(access, combatant.encounterId);
  const gm = isGm(access.actor);
  // Players may only adjust their own token's HP when the GM enabled it implicitly via manageCombat.
  requirePermission(gm || access.actor.permissions.manageCombat, "Sem permissão para alterar combatentes.");
  const patch = command.patch;
  await db
    .update(combatants)
    .set({
      name: patch.name ?? combatant.name,
      initiative: patch.initiative ?? combatant.initiative,
      hp: patch.hp ?? combatant.hp,
      maxHp: patch.maxHp ?? combatant.maxHp,
      ac: patch.ac === undefined ? combatant.ac : patch.ac,
      conditions: patch.conditions ?? combatant.conditions,
      notes: patch.notes ?? combatant.notes,
      isVisible: patch.isVisible ?? combatant.isVisible,
    })
    .where(eq(combatants.id, combatant.id));

  if (patch.hp !== undefined && combatant.tokenId) {
    const [token] = await db.select().from(tokens).where(eq(tokens.id, combatant.tokenId)).limit(1);
    if (token) {
      await db
        .update(tokens)
        .set({ bars: { ...token.bars, hp: patch.hp, maxHp: patch.maxHp ?? combatant.maxHp }, updatedAt: new Date() })
        .where(eq(tokens.id, token.id));
      await publishEvent({
        campaignId: access.campaign.id,
        type: "token.updated",
        payload: { tokenId: token.id, mapId: token.mapId, gmOnly: token.hiddenFromPlayers },
        actorId: actor.id,
      });
    }
  }

  await publishEvent({
    campaignId: access.campaign.id,
    type: "combat.updated",
    payload: { encounterId: encounter.id, action: "combatant-updated", gmOnly: !combatant.isVisible },
    actorId: actor.id,
  });
  return { combatantId: combatant.id };
};

export const combatRemove: Handler<"combat.remove"> = async (access, actor, command) => {
  const [combatant] = await db.select().from(combatants).where(eq(combatants.id, command.combatantId)).limit(1);
  if (!combatant) throw new HttpError(404, "Combatente não encontrado.");
  const encounter = await loadEncounter(access, combatant.encounterId);
  requirePermission(isGm(access.actor) || access.actor.permissions.manageCombat, "Sem permissão para gerenciar combate.");
  await db.delete(combatants).where(eq(combatants.id, combatant.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "combat.updated",
    payload: { encounterId: encounter.id, action: "combatant-removed" },
    actorId: actor.id,
  });
  return { deleted: combatant.id };
};

export const combatNext: Handler<"combat.next"> = async (access, actor, command) => {
  const encounter = await loadEncounter(access, command.encounterId);
  requirePermission(isGm(access.actor) || access.actor.permissions.manageCombat, "Sem permissão para gerenciar combate.");
  const roster = await db
    .select()
    .from(combatants)
    .where(eq(combatants.encounterId, encounter.id))
    .orderBy(desc(combatants.initiative), asc(combatants.sortIndex));
  if (roster.length === 0) return { round: encounter.round, turnIndex: 0 };
  const count = roster.length;
  let turnIndex = encounter.turnIndex + command.direction;
  let round = encounter.round;
  if (turnIndex >= count) {
    turnIndex = 0;
    round += 1;
    // Tick down round-based conditions at the end of a round.
    for (const combatant of roster) {
      if (!combatant.conditions.length) continue;
      const nextConditions = combatant.conditions
        .map((condition) => (condition.rounds && condition.rounds > 0 ? { ...condition, rounds: condition.rounds - 1 } : condition))
        .filter((condition) => condition.rounds === null || condition.rounds === undefined || condition.rounds > 0);
      if (nextConditions.length !== combatant.conditions.length) {
        await db.update(combatants).set({ conditions: nextConditions }).where(eq(combatants.id, combatant.id));
      }
    }
  }
  if (turnIndex < 0) {
    turnIndex = count - 1;
    round = Math.max(1, round - 1);
  }
  await db.update(encounters).set({ turnIndex, round, updatedAt: new Date() }).where(eq(encounters.id, encounter.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "combat.updated",
    payload: { encounterId: encounter.id, action: "turn", round, turnIndex, activeCombatantId: roster[turnIndex]?.id ?? null },
    actorId: actor.id,
  });
  return { round, turnIndex, activeCombatantId: roster[turnIndex]?.id ?? null };
};

export const combatEnd: Handler<"combat.end"> = async (access, actor, command) => {
  const encounter = await loadEncounter(access, command.encounterId);
  requirePermission(isGm(access.actor) || access.actor.permissions.manageCombat, "Sem permissão para gerenciar combate.");
  await db.update(encounters).set({ isActive: false, updatedAt: new Date() }).where(eq(encounters.id, encounter.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "combat.updated",
    payload: { encounterId: encounter.id, action: "ended" },
    actorId: actor.id,
  });
  return { encounterId: encounter.id };
};

/* ------------------------------ journal ----------------------------- */

export const journalSave: Handler<"journal.save"> = async (access, actor, command) => {
  const gm = isGm(access.actor);
  if (command.visibility === "gm" || command.kind === "secret") {
    requirePermission(gm, "Conteúdo secreto é exclusivo do mestre.");
  }
  if (command.id) {
    const [existing] = await db.select().from(journalEntries).where(eq(journalEntries.id, command.id)).limit(1);
    if (!existing) throw new HttpError(404, "Entrada não encontrada.");
    if (existing.campaignId !== access.campaign.id) throw new HttpError(403, "Entrada pertence a outra campanha.");
    if (!gm && existing.authorId !== actor.id) throw new HttpError(403, "Somente o autor ou o mestre edita esta entrada.");
    await db
      .update(journalEntries)
      .set({
        title: command.title,
        body: command.body,
        kind: gm ? command.kind : "note",
        visibility: gm ? command.visibility : "players",
        tags: command.tags ?? existing.tags,
        pinned: command.pinned ?? existing.pinned,
        imageUrl: command.imageUrl === undefined ? existing.imageUrl : command.imageUrl,
        updatedAt: new Date(),
      })
      .where(eq(journalEntries.id, existing.id));
    await publishEvent({
      campaignId: access.campaign.id,
      type: "journal.updated",
      payload: { entryId: existing.id, action: "updated", gmOnly: (gm ? command.visibility : "players") === "gm" },
      actorId: actor.id,
    });
    return { entryId: existing.id };
  }
  const [created] = await db
    .insert(journalEntries)
    .values({
      campaignId: access.campaign.id,
      authorId: actor.id,
      title: command.title,
      body: command.body,
      kind: gm ? command.kind : "note",
      visibility: gm ? command.visibility : "players",
      tags: command.tags ?? [],
      pinned: command.pinned ?? false,
      imageUrl: command.imageUrl ?? null,
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "journal.updated",
    payload: { entryId: created.id, action: "created", gmOnly: (gm ? command.visibility : "players") === "gm" },
    actorId: actor.id,
  });
  return { entryId: created.id };
};

export const journalDelete: Handler<"journal.delete"> = async (access, actor, command) => {
  const [existing] = await db.select().from(journalEntries).where(eq(journalEntries.id, command.id)).limit(1);
  if (!existing) throw new HttpError(404, "Entrada não encontrada.");
  if (existing.campaignId !== access.campaign.id) throw new HttpError(403, "Entrada pertence a outra campanha.");
  requirePermission(isGm(access.actor) || existing.authorId === actor.id, "Sem permissão para excluir esta entrada.");
  await db.delete(journalEntries).where(eq(journalEntries.id, existing.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "journal.updated",
    payload: { entryId: existing.id, action: "deleted", gmOnly: existing.visibility === "gm" },
    actorId: actor.id,
  });
  return { deleted: existing.id };
};

/* --------------------------- scheduled events ------------------------ */

export const eventSchedule: Handler<"event.schedule"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre programa eventos.");
  const [created] = await db
    .insert(scheduledEvents)
    .values({
      campaignId: access.campaign.id,
      title: command.title,
      description: command.description ?? "",
      kind: command.kind,
      triggerAt: command.triggerAt ? new Date(command.triggerAt) : null,
      payload: command.payload ?? {},
      createdBy: actor.id,
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "system.notice",
    payload: { scope: "gm", text: `Evento programado: ${created.title}`, gmOnly: true },
    actorId: actor.id,
  });
  return { eventId: created.id };
};

export const eventTrigger: Handler<"event.trigger"> = async (access, actor, command) => {
  const [event] = await db.select().from(scheduledEvents).where(eq(scheduledEvents.id, command.id)).limit(1);
  if (!event) throw new HttpError(404, "Evento não encontrado.");
  if (event.campaignId !== access.campaign.id) throw new HttpError(403, "Evento pertence a outra campanha.");
  requirePermission(isGm(access.actor), "Somente o mestre dispara eventos.");
  await db.update(scheduledEvents).set({ executedAt: new Date() }).where(eq(scheduledEvents.id, event.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "system.notice",
    payload: {
      scope: "table",
      eventKind: event.kind,
      text: event.title,
      description: event.description,
      payload: event.payload,
    },
    actorId: actor.id,
  });
  return { triggered: event.id };
};

export const eventDelete: Handler<"event.delete"> = async (access, actor, command) => {
  const [event] = await db.select().from(scheduledEvents).where(eq(scheduledEvents.id, command.id)).limit(1);
  if (!event) throw new HttpError(404, "Evento não encontrado.");
  if (event.campaignId !== access.campaign.id) throw new HttpError(403, "Evento pertence a outra campanha.");
  requirePermission(isGm(access.actor), "Somente o mestre remove eventos.");
  await db.delete(scheduledEvents).where(eq(scheduledEvents.id, event.id));
  return { deleted: event.id };
};

/* ------------------------------ members ------------------------------ */

export const memberInvite: Handler<"member.invite"> = async (access, actor, command) => {
  requirePermission(canInvite(access.actor), "Sem permissão para convidar jogadores.");
  const code = shortCode(9);
  const expiresAt = command.expiresInHours ? new Date(Date.now() + command.expiresInHours * 3600 * 1000) : null;
  const [invite] = await db
    .insert(campaignInvites)
    .values({
      campaignId: access.campaign.id,
      code,
      createdBy: actor.id,
      role: command.role,
      maxUses: command.maxUses,
      expiresAt,
    })
    .returning();
  return { code: invite.code, expiresAt: invite.expiresAt?.toISOString() ?? null };
};

export const memberUpdate: Handler<"member.update"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre gerencia participantes.");
  if (command.userId === access.campaign.ownerId && command.patch.role && command.patch.role !== "gm") {
    throw new HttpError(400, "O mestre responsável não pode ser rebaixado.");
  }
  const [member] = await db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, access.campaign.id), eq(campaignMembers.userId, command.userId)))
    .limit(1);
  if (!member) throw new HttpError(404, "Participante não encontrado.");
  const role = command.patch.role ?? member.role;
  const mergedPermissions = { ...(member.role === role ? member.permissions : defaultPermissions(role)), ...(command.patch.permissions ?? {}) };
  await db
    .update(campaignMembers)
    .set({
      role,
      status: command.patch.status ?? member.status,
      characterId: command.patch.characterId === undefined ? member.characterId : command.patch.characterId,
      permissions: mergedPermissions,
    })
    .where(eq(campaignMembers.id, member.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "member.updated",
    payload: { userId: command.userId, action: "updated" },
    actorId: actor.id,
  });
  return { userId: command.userId, role };
};

export const memberRemove: Handler<"member.remove"> = async (access, actor, command) => {
  const isSelf = command.userId === actor.id;
  requirePermission(isGm(access.actor) || isSelf, "Sem permissão para remover este participante.");
  if (command.userId === access.campaign.ownerId) throw new HttpError(400, "O mestre responsável não pode ser removido.");
  await db
    .delete(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, access.campaign.id), eq(campaignMembers.userId, command.userId)));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "member.updated",
    payload: { userId: command.userId, action: "removed" },
    actorId: actor.id,
  });
  return { removed: command.userId };
};

/* ----------------------------- snapshots ----------------------------- */

export const snapshotCreate: Handler<"snapshot.create"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre cria backups da campanha.");
  const bundle = await buildCampaignBundle(access.campaign);
  const serialized = JSON.stringify(bundle);
  const [snapshot] = await db
    .insert(snapshots)
    .values({
      campaignId: access.campaign.id,
      label: command.label ?? `Backup ${new Date().toLocaleString("pt-BR")}`,
      kind: "manual",
      createdBy: actor.id,
      sizeBytes: serialized.length,
      data: bundle as unknown as Record<string, unknown>,
    })
    .returning();
  await pruneSnapshots(access.campaign.id, 25);
  await publishEvent({
    campaignId: access.campaign.id,
    type: "session.saved",
    payload: { action: "snapshot", snapshotId: snapshot.id, gmOnly: true },
    actorId: actor.id,
  });
  return { snapshotId: snapshot.id, sizeBytes: snapshot.sizeBytes };
};

async function pruneSnapshots(campaignId: string, keep: number): Promise<void> {
  const rows = await db
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(eq(snapshots.campaignId, campaignId))
    .orderBy(desc(snapshots.createdAt));
  const excess = rows.slice(keep);
  for (const row of excess) {
    await db.delete(snapshots).where(eq(snapshots.id, row.id));
  }
}

export const snapshotRestore: Handler<"snapshot.restore"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre restaura backups.");
  const [snapshot] = await db.select().from(snapshots).where(eq(snapshots.id, command.snapshotId)).limit(1);
  if (!snapshot) throw new HttpError(404, "Backup não encontrado.");
  if (snapshot.campaignId !== access.campaign.id) throw new HttpError(403, "Backup pertence a outra campanha.");

  const bundle = snapshot.data as unknown as CampaignBundle;
  if (!bundle || bundle.format !== "ludatom-campaign") throw new HttpError(400, "Backup em formato não suportado.");
  const campaignId = access.campaign.id;

  // Safety net: snapshot the current state before overwriting it.
  const safety = await buildCampaignBundle(access.campaign);
  await db.insert(snapshots).values({
    campaignId,
    label: `Pré-restauração (${new Date().toLocaleString("pt-BR")})`,
    kind: "pre-restore",
    createdBy: actor.id,
    sizeBytes: JSON.stringify(safety).length,
    data: safety as unknown as Record<string, unknown>,
  });

  const validUserIds = new Set((await db.select({ id: users.id }).from(users)).map((u) => u.id));
  const userId = (value: unknown): string | null => (typeof value === "string" && validUserIds.has(value) ? value : null);

  await db.delete(tokens).where(eq(tokens.campaignId, campaignId));
  await db.delete(encounters).where(eq(encounters.campaignId, campaignId));
  await db.delete(maps).where(eq(maps.campaignId, campaignId));
  await db.delete(journalEntries).where(eq(journalEntries.campaignId, campaignId));
  await db.delete(scheduledEvents).where(eq(scheduledEvents.campaignId, campaignId));
  const existingCharacters = await db.select({ id: characters.id }).from(characters).where(eq(characters.campaignId, campaignId));
  for (const row of existingCharacters) {
    await db.delete(inventoryItems).where(eq(inventoryItems.characterId, row.id));
  }
  await db.delete(characters).where(eq(characters.campaignId, campaignId));
  await db.delete(items).where(eq(items.campaignId, campaignId));

  const mapIds = new Set<string>();
  for (const rawMap of bundle.maps ?? []) {
    const row = rawMap as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : null;
    if (!id) continue;
    mapIds.add(id);
    await db
      .insert(maps)
      .values({
        id,
        campaignId,
        ownerId: userId(row.ownerId) ?? actor.id,
        name: String(row.name ?? "Mapa").slice(0, 90),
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
      })
      .onConflictDoNothing();
  }

  const templateIds = new Set<string>();
  for (const rawTemplate of bundle.templates ?? []) {
    const row = rawTemplate as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : null;
    if (!id) continue;
    templateIds.add(id);
    await db
      .insert(sheetTemplates)
      .values({
        id,
        campaignId,
        ownerId: userId(row.ownerId) ?? actor.id,
        name: String(row.name ?? "Modelo").slice(0, 90),
        description: String(row.description ?? "").slice(0, 1000),
        schema: (row.schema as never) ?? { sections: [] },
        isPublic: Boolean(row.isPublic),
      })
      .onConflictDoNothing();
  }

  const characterIds = new Set<string>();
  for (const rawCharacter of bundle.characters ?? []) {
    const row = rawCharacter as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : null;
    if (!id) continue;
    characterIds.add(id);
    const templateId = typeof row.templateId === "string" && templateIds.has(row.templateId) ? row.templateId : null;
    await db
      .insert(characters)
      .values({
        id,
        campaignId,
        ownerId: userId(row.ownerId),
        templateId,
        name: String(row.name ?? "Personagem").slice(0, 90),
        kind: (row.kind as never) ?? "npc",
        imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
        data: (row.data as never) ?? {},
        lockedFields: (row.lockedFields as never) ?? [],
        notes: String(row.notes ?? "").slice(0, 20000),
        isPrivate: Boolean(row.isPrivate),
      })
      .onConflictDoNothing();
  }

  const itemIds = new Set<string>();
  for (const rawItem of bundle.items ?? []) {
    const row = rawItem as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : null;
    if (!id) continue;
    itemIds.add(id);
    await db
      .insert(items)
      .values({
        id,
        campaignId,
        ownerId: userId(row.ownerId),
        name: String(row.name ?? "Item").slice(0, 90),
        category: String(row.category ?? "misc").slice(0, 40),
        description: String(row.description ?? "").slice(0, 2000),
        weight: Number(row.weight) || 0,
        volume: Number(row.volume) || 0,
        capacity: Number(row.capacity) || 0,
        isContainer: Boolean(row.isContainer),
        imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
        data: (row.data as never) ?? {},
      })
      .onConflictDoNothing();
  }

  for (const rawInv of bundle.inventory ?? []) {
    const row = rawInv as Record<string, unknown>;
    const characterId = typeof row.characterId === "string" ? row.characterId : null;
    const itemId = typeof row.itemId === "string" ? row.itemId : null;
    if (!characterId || !itemId || !characterIds.has(characterId) || !itemIds.has(itemId)) continue;
    await db
      .insert(inventoryItems)
      .values({
        characterId,
        itemId,
        quantity: Number(row.quantity) || 1,
        equipped: Boolean(row.equipped),
        notes: typeof row.notes === "string" ? row.notes.slice(0, 2000) : null,
      })
      .onConflictDoNothing();
  }

  for (const rawToken of bundle.tokens ?? []) {
    const row = rawToken as Record<string, unknown>;
    const mapId = typeof row.mapId === "string" ? row.mapId : null;
    if (!mapId || !mapIds.has(mapId)) continue;
    await db
      .insert(tokens)
      .values({
        campaignId,
        mapId,
        characterId: typeof row.characterId === "string" && characterIds.has(row.characterId) ? row.characterId : null,
        ownerId: userId(row.ownerId),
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
      })
      .onConflictDoNothing();
  }

  for (const rawJournal of bundle.journal ?? []) {
    const row = rawJournal as Record<string, unknown>;
    await db.insert(journalEntries).values({
      campaignId,
      authorId: userId(row.authorId) ?? actor.id,
      title: String(row.title ?? "Nota").slice(0, 140),
      body: String(row.body ?? "").slice(0, 100000),
      kind: (row.kind as never) ?? "note",
      visibility: (row.visibility as never) ?? "gm",
      tags: (row.tags as never) ?? [],
      pinned: Boolean(row.pinned),
      imageUrl: typeof row.imageUrl === "string" ? row.imageUrl.slice(0, 500) : null,
    });
  }

  const encounterIds = new Set<string>();
  for (const rawEncounter of bundle.encounters ?? []) {
    const row = rawEncounter as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : null;
    if (!id) continue;
    encounterIds.add(id);
    const mapId = typeof row.mapId === "string" && mapIds.has(row.mapId) ? row.mapId : null;
    await db
      .insert(encounters)
      .values({
        id,
        campaignId,
        mapId,
        name: String(row.name ?? "Encontro").slice(0, 90),
        round: Number(row.round) || 0,
        turnIndex: Number(row.turnIndex) || 0,
        isActive: false,
        settings: (row.settings as never) ?? {},
      })
      .onConflictDoNothing();
  }

  for (const rawCombatant of bundle.combatants ?? []) {
    const row = rawCombatant as Record<string, unknown>;
    const encounterId = typeof row.encounterId === "string" ? row.encounterId : null;
    if (!encounterId || !encounterIds.has(encounterId)) continue;
    await db.insert(combatants).values({
      encounterId,
      tokenId: null,
      name: String(row.name ?? "Combatente").slice(0, 90),
      initiative: Number(row.initiative) || 0,
      hp: Number(row.hp) || 0,
      maxHp: Number(row.maxHp) || 0,
      conditions: (row.conditions as never) ?? [],
      notes: typeof row.notes === "string" ? row.notes.slice(0, 2000) : null,
      isVisible: row.isVisible === undefined ? true : Boolean(row.isVisible),
      sortIndex: Number(row.sortIndex) || 0,
    });
  }

  for (const rawEvent of bundle.scheduledEvents ?? []) {
    const row = rawEvent as Record<string, unknown>;
    await db.insert(scheduledEvents).values({
      campaignId,
      title: String(row.title ?? "Evento").slice(0, 140),
      description: String(row.description ?? "").slice(0, 2000),
      kind: (row.kind as never) ?? "message",
      triggerAt: null,
      payload: (row.payload as never) ?? {},
      createdBy: actor.id,
    });
  }

  await db.update(campaigns).set({ updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
  await publishEvent({
    campaignId,
    type: "session.saved",
    payload: { action: "restored", snapshotId: snapshot.id },
    actorId: actor.id,
  });
  return { restored: snapshot.id };
};

/* ----------------------------- settings ------------------------------ */

export const settingsUpdate: Handler<"settings.update"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre altera as configurações da campanha.");
  const merged = normalizeSettings(mergeDeep(access.campaign.settings as unknown as Record<string, unknown>, command.patch));
  await db.update(campaigns).set({ settings: merged, updatedAt: new Date() }).where(eq(campaigns.id, access.campaign.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "system.notice",
    payload: { scope: "table", text: "Configurações da campanha atualizadas.", settings: merged },
    actorId: actor.id,
  });
  return { settings: merged };
};

function mergeDeep(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    if (value && typeof value === "object" && !Array.isArray(value) && current && typeof current === "object" && !Array.isArray(current)) {
      out[key] = mergeDeep(current as Record<string, unknown>, value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}
