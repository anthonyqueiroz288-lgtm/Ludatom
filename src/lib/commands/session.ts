/** Session-level commands: maps, tokens, fog, dice, chat, audio, voice, NPC AI. */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { campaigns, chatMessages, diceRolls, maps, tokens } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/session";
import type { CampaignAccess } from "@/lib/campaigns";
import { FormulaError, rollFormula } from "@/lib/dice";
import { canChat, canEditMap, canMoveToken, canRevealFog, canUseDice, isGm } from "@/lib/permissions";
import { publishEvent } from "@/lib/realtime";
import { hasLineOfSight, pathBlocked, segmentsForShapes } from "@/lib/vtt/vision";
import type { Command } from "./schemas";
import type { FogState, LayerKind, MapLayerDef, MapSettings, MapShape } from "@/lib/types";

export type MapRow = typeof maps.$inferSelect;
export type TokenRow = typeof tokens.$inferSelect;

export function defaultLayers(): MapLayerDef[] {
  const defs: Array<[LayerKind, string]> = [
    ["background", "Fundo"],
    ["terrain", "Terreno"],
    ["walls", "Paredes"],
    ["objects", "Objetos"],
    ["tokens", "Tokens"],
    ["lighting", "Iluminação"],
    ["gm", "Secreto (Mestre)"],
    ["notes", "Anotações"],
  ];
  return defs.map(([kind, name], index) => ({
    id: `layer-${kind}`,
    name,
    kind,
    visible: true,
    locked: false,
    opacity: 1,
    ...(index === 6 ? { visible: false } : {}),
  }));
}

export function defaultMapSettings(gridType: MapSettings["gridType"] = "square"): MapSettings {
  return {
    gridType,
    gridSize: 70,
    showGrid: true,
    backgroundColor: "#1b1712",
    wallsBlockMovement: false,
    diagonalCost: 1,
  };
}

export function defaultFog(): FogState {
  return { enabled: false, mode: "manual", revealed: [], shared: true };
}

export function requirePermission(allowed: boolean, message: string): void {
  if (!allowed) throw new HttpError(403, message);
}

export async function loadMap(access: CampaignAccess, mapId: string, allowTemplate = false): Promise<MapRow> {
  const [map] = await db.select().from(maps).where(eq(maps.id, mapId)).limit(1);
  if (!map) throw new HttpError(404, "Mapa não encontrado.");
  if (map.campaignId !== access.campaign.id && !(allowTemplate && map.isTemplate)) {
    throw new HttpError(403, "Mapa pertence a outra campanha.");
  }
  return map;
}

export async function loadToken(access: CampaignAccess, tokenId: string): Promise<TokenRow> {
  const [token] = await db.select().from(tokens).where(eq(tokens.id, tokenId)).limit(1);
  if (!token) throw new HttpError(404, "Token não encontrado.");
  if (token.campaignId !== access.campaign.id) throw new HttpError(403, "Token pertence a outra campanha.");
  return token;
}

type Handler<T extends Command["type"]> = (
  access: CampaignAccess,
  actor: SessionUser,
  command: Extract<Command, { type: T }>,
) => Promise<Record<string, unknown>>;

/* ------------------------------- maps ------------------------------- */

export const mapCreate: Handler<"map.create"> = async (access, actor, command) => {
  requirePermission(canEditMap(access.actor), "Sem permissão para criar mapas.");
  const [map] = await db
    .insert(maps)
    .values({
      campaignId: access.campaign.id,
      ownerId: actor.id,
      name: command.name,
      width: command.width,
      height: command.height,
      layers: defaultLayers(),
      shapes: [],
      fog: defaultFog(),
      settings: { ...defaultMapSettings(command.gridType ?? "square"), backgroundUrl: command.backgroundUrl },
      authorName: actor.displayName,
      category: "generic",
    })
    .returning();
  if (!access.campaign.activeMapId) {
    await db.update(campaigns).set({ activeMapId: map.id, updatedAt: new Date() }).where(eq(campaigns.id, access.campaign.id));
  }
  await publishEvent({ campaignId: access.campaign.id, type: "map.updated", payload: { mapId: map.id, action: "created" }, actorId: actor.id });
  return { mapId: map.id };
};

export const mapUpdate: Handler<"map.update"> = async (access, actor, command) => {
  const map = await loadMap(access, command.mapId);
  requirePermission(canEditMap(access.actor), "Sem permissão para editar mapas.");
  const patch = command.patch;
  const nextWidth = patch.width ?? map.width;
  const nextHeight = patch.height ?? map.height;
  await db
    .update(maps)
    .set({
      name: patch.name ?? map.name,
      description: patch.description ?? map.description,
      width: nextWidth,
      height: nextHeight,
      layers: patch.layers ?? map.layers,
      shapes: (patch.shapes as MapShape[] | undefined) ?? map.shapes,
      settings: patch.settings ? { ...map.settings, ...patch.settings } : map.settings,
      fog: patch.fog ?? map.fog,
      category: patch.category ?? map.category,
      tags: patch.tags ?? map.tags,
      version: map.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(maps.id, map.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "map.updated",
    payload: { mapId: map.id, action: "updated", version: map.version + 1 },
    actorId: actor.id,
  });
  return { mapId: map.id, version: map.version + 1 };
};

export const mapFog: Handler<"map.fog"> = async (access, actor, command) => {
  const map = await loadMap(access, command.mapId);
  requirePermission(canRevealFog(access.actor), "Somente o mestre pode alterar a neblina.");
  const fog: FogState = { ...map.fog, revealed: [...map.fog.revealed] };
  const set = new Set(fog.revealed);
  let changedCells: string[] = [];

  if (command.action === "reset") {
    set.clear();
  } else if (command.action === "mode") {
    fog.mode = command.mode ?? fog.mode;
  } else if (command.action === "toggle") {
    fog.enabled = !fog.enabled;
  } else {
    let cells = command.cells ?? [];
    if (command.rect) {
      const rect = command.rect;
      cells = [];
      for (let col = Math.floor(rect.x); col < rect.x + rect.w; col += 1) {
        for (let row = Math.floor(rect.y); row < rect.y + rect.h; row += 1) cells.push(`${col}:${row}`);
      }
    }
    if (cells.length === 0) throw new HttpError(400, "Nenhuma célula informada.");
    if (command.action === "reveal") {
      for (const cell of cells) set.add(cell);
      fog.enabled = true;
    } else {
      for (const cell of cells) set.delete(cell);
    }
    changedCells = cells.slice(0, 5000);
  }

  fog.revealed = Array.from(set).slice(0, 20000);
  await db.update(maps).set({ fog, updatedAt: new Date() }).where(eq(maps.id, map.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "map.fog",
    payload: { mapId: map.id, action: command.action, cells: changedCells, mode: fog.mode, enabled: fog.enabled, shared: fog.shared },
    actorId: actor.id,
  });
  return { revealed: fog.revealed.length, enabled: fog.enabled, mode: fog.mode };
};

export const mapDelete: Handler<"map.delete"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre pode excluir mapas.");
  const map = await loadMap(access, command.mapId);
  const remaining = await db.select({ id: maps.id }).from(maps).where(eq(maps.campaignId, access.campaign.id));
  if (remaining.length <= 1) throw new HttpError(400, "A campanha precisa de ao menos um mapa.");
  await db.delete(maps).where(eq(maps.id, map.id));
  if (access.campaign.activeMapId === map.id) {
    const next = remaining.find((m) => m.id !== map.id);
    await db.update(campaigns).set({ activeMapId: next?.id ?? null, updatedAt: new Date() }).where(eq(campaigns.id, access.campaign.id));
  }
  await publishEvent({ campaignId: access.campaign.id, type: "map.updated", payload: { mapId: map.id, action: "deleted" }, actorId: actor.id });
  return { deleted: map.id };
};

/** Copies a template/library map (or one of the campaign maps) into the campaign. */
export const mapImport: Handler<"map.import"> = async (access, actor, command) => {
  requirePermission(canEditMap(access.actor), "Sem permissão para importar mapas.");
  const source = await loadMap(access, command.libraryMapId, true);
  if (!source.isTemplate && !source.isPublic && source.campaignId !== access.campaign.id) {
    throw new HttpError(403, "Este mapa não está disponível para importação.");
  }
  const result = await insertMapCopy(access, actor, source, command.name ?? source.name);
  await publishEvent({ campaignId: access.campaign.id, type: "map.updated", payload: { mapId: result.mapId, action: "created" }, actorId: actor.id });
  return result;
};

export const mapDuplicate: Handler<"map.duplicate"> = async (access, actor, command) => {
  requirePermission(canEditMap(access.actor), "Sem permissão para duplicar mapas.");
  const map = await loadMap(access, command.mapId);
  const result = await insertMapCopy(access, actor, map, command.name ?? `${map.name} (cópia)`);
  await publishEvent({ campaignId: access.campaign.id, type: "map.updated", payload: { mapId: result.mapId, action: "created" }, actorId: actor.id });
  return result;
};

async function insertMapCopy(access: CampaignAccess, actor: SessionUser, map: MapRow, name: string): Promise<Record<string, unknown>> {
  const [copy] = await db
    .insert(maps)
    .values({
      campaignId: access.campaign.id,
      ownerId: actor.id,
      name,
      description: map.description,
      width: map.width,
      height: map.height,
      layers: map.layers,
      shapes: map.shapes,
      fog: defaultFog(),
      settings: map.settings,
      scene3d: map.scene3d,
      category: map.category,
      tags: map.tags,
      authorName: actor.displayName,
    })
    .returning();
  const sourceTokens = await db.select().from(tokens).where(eq(tokens.mapId, map.id));
  if (sourceTokens.length > 0) {
    await db.insert(tokens).values(
      sourceTokens.map((token) => ({
        campaignId: access.campaign.id,
        mapId: copy.id,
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
        layer: token.layer,
        zIndex: token.zIndex,
        vision: token.vision,
        bars: token.bars,
        conditions: token.conditions,
        ai: token.ai,
        permissions: token.permissions,
        hiddenFromPlayers: token.hiddenFromPlayers,
      })),
    );
  }
  return { mapId: copy.id };
}

export const sceneSet: Handler<"scene.set"> = async (access, actor, command) => {
  const map = await loadMap(access, command.mapId);
  requirePermission(canEditMap(access.actor), "Sem permissão para trocar de cena.");
  await db.update(campaigns).set({ activeMapId: map.id, updatedAt: new Date() }).where(eq(campaigns.id, access.campaign.id));
  await publishEvent({ campaignId: access.campaign.id, type: "scene.changed", payload: { mapId: map.id, name: map.name }, actorId: actor.id });
  return { mapId: map.id };
};

/* ------------------------------ tokens ------------------------------ */

export const tokenCreate: Handler<"token.create"> = async (access, actor, command) => {
  const map = await loadMap(access, command.mapId);
  const gm = isGm(access.actor);
  requirePermission(gm || access.actor.permissions.controlNpcs, "Somente o mestre adiciona tokens.");
  const clampedX = Math.min(map.width - 0.5, Math.max(0, command.x));
  const clampedY = Math.min(map.height - 0.5, Math.max(0, command.y));
  const [token] = await db
    .insert(tokens)
    .values({
      campaignId: access.campaign.id,
      mapId: map.id,
      characterId: command.characterId ?? null,
      ownerId: command.ownerId ?? null,
      name: command.name,
      kind: command.kind,
      imageUrl: command.imageUrl ?? null,
      color: command.color ?? "#c9a227",
      x: clampedX,
      y: clampedY,
      size: command.size ?? 1,
      vision: command.vision ?? { radius: 8, enabled: true, darkvision: 0, dim: 3, bright: 7 },
      bars: command.bars ?? {},
      permissions: command.permissions ?? { move: "owner", view: "all" },
      hiddenFromPlayers: command.hiddenFromPlayers ?? false,
      ai: (command.ai as Record<string, unknown>) ?? {},
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "token.created",
    payload: { tokenId: token.id, mapId: map.id, gmOnly: token.hiddenFromPlayers },
    actorId: actor.id,
  });
  return { tokenId: token.id };
};

export const tokenMove: Handler<"token.move"> = async (access, actor, command) => {
  const token = await loadToken(access, command.tokenId);
  requirePermission(canMoveToken(access.actor, token), "Você não pode mover este token.");
  const map = await loadMap(access, token.mapId);
  const x = Math.min(map.width - 0.5, Math.max(0, command.x));
  const y = Math.min(map.height - 0.5, Math.max(0, command.y));
  if (!isGm(access.actor) && map.settings.wallsBlockMovement) {
    if (pathBlocked([token.x, token.y], [x, y], map.shapes)) {
      throw new HttpError(400, "Movimento bloqueado por uma parede ou porta fechada.");
    }
  }
  await db.update(tokens).set({ x, y, updatedAt: new Date() }).where(eq(tokens.id, token.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "token.moved",
    payload: { tokenId: token.id, mapId: token.mapId, x, y },
    actorId: actor.id,
  });
  return { tokenId: token.id, x, y };
};

export const tokenUpdate: Handler<"token.update"> = async (access, actor, command) => {
  const token = await loadToken(access, command.tokenId);
  const gm = isGm(access.actor);
  const ownsToken =
    token.ownerId === actor.id || Boolean(token.characterId && token.characterId === access.actor.characterId);
  requirePermission(gm || ownsToken, "Sem permissão para editar este token.");
  const patch = command.patch;
  if (!gm && (patch.hiddenFromPlayers !== undefined || patch.permissions || patch.ownerId !== undefined || patch.ai)) {
    throw new HttpError(403, "Somente o mestre altera visibilidade, permissões e IA.");
  }
  await db
    .update(tokens)
    .set({
      name: patch.name ?? token.name,
      imageUrl: patch.imageUrl === undefined ? token.imageUrl : patch.imageUrl,
      color: patch.color ?? token.color,
      size: patch.size ?? token.size,
      rotation: patch.rotation ?? token.rotation,
      vision: patch.vision ? { ...token.vision, ...patch.vision } : token.vision,
      bars: patch.bars ? { ...token.bars, ...patch.bars } : token.bars,
      conditions: patch.conditions ?? token.conditions,
      permissions: patch.permissions ? { ...token.permissions, ...patch.permissions } : token.permissions,
      hiddenFromPlayers: patch.hiddenFromPlayers ?? token.hiddenFromPlayers,
      ai: patch.ai ? { ...(token.ai as Record<string, unknown>), ...patch.ai } : token.ai,
      ownerId: patch.ownerId === undefined ? token.ownerId : patch.ownerId,
      characterId: patch.characterId === undefined ? token.characterId : patch.characterId,
      updatedAt: new Date(),
    })
    .where(eq(tokens.id, token.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "token.updated",
    payload: { tokenId: token.id, mapId: token.mapId, gmOnly: token.hiddenFromPlayers || Boolean(patch.hiddenFromPlayers) },
    actorId: actor.id,
  });
  return { tokenId: token.id };
};

export const tokenDelete: Handler<"token.delete"> = async (access, actor, command) => {
  const token = await loadToken(access, command.tokenId);
  const gm = isGm(access.actor);
  requirePermission(gm || (token.ownerId === actor.id && access.actor.permissions.controlNpcs), "Sem permissão para remover este token.");
  await db.delete(tokens).where(eq(tokens.id, token.id));
  await publishEvent({
    campaignId: access.campaign.id,
    type: "token.deleted",
    payload: { tokenId: token.id, mapId: token.mapId, gmOnly: token.hiddenFromPlayers },
    actorId: actor.id,
  });
  return { deleted: token.id };
};

/* ------------------------------- dice ------------------------------- */

export const diceRoll: Handler<"dice.roll"> = async (access, actor, command) => {
  requirePermission(canUseDice(access.actor), "Você não tem permissão para rolar dados.");
  if (command.mode === "gm" && !isGm(access.actor)) throw new HttpError(403, "Rolagens secretas são exclusivas do mestre.");
  let result;
  try {
    result = rollFormula(command.formula);
  } catch (error) {
    if (error instanceof FormulaError) throw new HttpError(400, error.message);
    throw error;
  }
  result.mode = command.mode;
  const [row] = await db
    .insert(diceRolls)
    .values({
      campaignId: access.campaign.id,
      userId: actor.id,
      characterId: command.characterId ?? null,
      formula: result.formula,
      result,
      label: command.label ?? null,
      mode: command.mode,
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "dice.rolled",
    payload: {
      rollId: row.id,
      userId: actor.id,
      displayName: actor.displayName,
      label: command.label ?? null,
      mode: command.mode,
      result,
      gmOnly: command.mode === "gm",
    },
    actorId: actor.id,
  });
  return { rollId: row.id, result };
};

/* ------------------------------- chat ------------------------------- */

export const chatSend: Handler<"chat.send"> = async (access, actor, command) => {
  requirePermission(canChat(access.actor), "Você não pode enviar mensagens nesta mesa.");
  if (command.channel === "gm" && !isGm(access.actor)) throw new HttpError(403, "Canal exclusivo do mestre.");
  const recipientId = command.channel === "direct" ? (command.recipientId ?? null) : null;
  if (command.channel === "direct" && !recipientId) throw new HttpError(400, "Destinatário ausente.");
  const [message] = await db
    .insert(chatMessages)
    .values({
      campaignId: access.campaign.id,
      userId: actor.id,
      characterId: command.characterId ?? null,
      channel: command.channel,
      recipientId,
      body: command.body,
      meta: { authorName: actor.displayName },
    })
    .returning();
  await publishEvent({
    campaignId: access.campaign.id,
    type: "chat.message",
    payload: {
      messageId: message.id,
      channel: message.channel,
      body: message.body,
      userId: actor.id,
      displayName: actor.displayName,
      characterId: message.characterId,
      recipientId,
      gmOnly: message.channel === "gm",
      createdAt: message.createdAt.toISOString(),
    },
    actorId: actor.id,
  });
  return { messageId: message.id };
};

/* ------------------------------ audio ------------------------------- */

export const audioTrigger: Handler<"audio.trigger"> = async (access, actor, command) => {
  const gm = isGm(access.actor);
  requirePermission(gm || access.actor.permissions.useVoice, "Sem permissão para disparar sons.");
  await publishEvent({
    campaignId: access.campaign.id,
    type: "audio.trigger",
    payload: { sound: command.sound, x: command.x ?? null, y: command.y ?? null, mapId: command.mapId ?? null },
    actorId: actor.id,
  });
  return { triggered: command.sound };
};

/* ------------------------------ voice ------------------------------- */

export const voiceSignal: Handler<"voice.signal"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor) || access.actor.permissions.useVoice, "Sem permissão para usar a voz.");
  await publishEvent({
    campaignId: access.campaign.id,
    type: "voice.signal",
    payload: { to: command.targetUserId, from: actor.id, displayName: actor.displayName, data: command.data },
    actorId: actor.id,
  });
  return { ok: true };
};

/* ------------------------------- AI --------------------------------- */

const AI_BEHAVIORS = ["idle", "patrol", "listen", "investigate", "chase", "horde"] as const;

export const aiStep: Handler<"ai.step"> = async (access, actor, command) => {
  requirePermission(isGm(access.actor), "Somente o mestre controla a IA.");
  const map = await loadMap(access, command.mapId);
  const mapTokens = await db.select().from(tokens).where(and(eq(tokens.mapId, map.id), eq(tokens.campaignId, access.campaign.id)));
  const players = mapTokens.filter((t) => t.kind === "pc");
  const occluders = segmentsForShapes(map.shapes, { forLight: false });
  const moves: Array<{ tokenId: string; x: number; y: number }> = [];
  let processed = 0;

  for (const token of mapTokens) {
    if (processed >= 60) break;
    const ai = (token.ai ?? {}) as Record<string, unknown>;
    if (token.kind === "pc" || ai.enabled !== true) continue;
    processed += 1;
    const behavior = AI_BEHAVIORS.includes(ai.behavior as (typeof AI_BEHAVIORS)[number]) ? (ai.behavior as string) : "idle";
    const senses = Number(ai.senses ?? 8);
    const speed = Number(ai.speed ?? 1);
    if (behavior === "idle") continue;

    if (behavior === "patrol") {
      const route = Array.isArray(ai.route) ? (ai.route as [number, number][]) : [];
      if (route.length === 0) continue;
      const index = Number(ai.routeIndex ?? 0) % route.length;
      const [tx, ty] = route[index];
      const step = stepTowards(token.x, token.y, tx, ty, speed);
      if (Math.hypot(step.x - tx, step.y - ty) < 0.3) {
        const nextIndex = (index + 1) % route.length;
        await db
          .update(tokens)
          .set({ ai: { ...ai, routeIndex: nextIndex }, updatedAt: new Date() })
          .where(eq(tokens.id, token.id));
      } else {
        moves.push({ tokenId: token.id, x: step.x, y: step.y });
      }
      continue;
    }

    // listen / investigate / chase / horde: detect the nearest visible player token.
    let target: TokenRow | null = null;
    let bestDistance = Infinity;
    for (const player of players) {
      const distance = Math.hypot(player.x - token.x, player.y - token.y);
      if (distance > senses || distance >= bestDistance) continue;
      if (!hasLineOfSight([token.x, token.y], [player.x, player.y], occluders)) continue;
      target = player;
      bestDistance = distance;
    }
    if (!target) continue;
    const step = stepTowards(token.x, token.y, target.x, target.y, speed);
    const blocked = pathBlocked([token.x, token.y], [step.x, step.y], map.shapes);
    if (blocked) continue;
    moves.push({ tokenId: token.id, x: step.x, y: step.y });
  }

  for (const move of moves) {
    const x = Math.min(map.width - 0.5, Math.max(0, move.x));
    const y = Math.min(map.height - 0.5, Math.max(0, move.y));
    await db.update(tokens).set({ x, y, updatedAt: new Date() }).where(eq(tokens.id, move.tokenId));
    await publishEvent({
      campaignId: access.campaign.id,
      type: "token.moved",
      payload: { tokenId: move.tokenId, mapId: map.id, x, y, ai: true },
      actorId: actor.id,
    });
  }
  return { processed, moved: moves.length };
};

function stepTowards(x: number, y: number, tx: number, ty: number, speed: number): { x: number; y: number } {
  const dx = tx - x;
  const dy = ty - y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.0001) return { x, y };
  const step = Math.min(speed, distance);
  return { x: x + (dx / distance) * step, y: y + (dy / distance) * step };
}

/** Loads the visible token set for a viewer (used by state + SSE consumers). */
export async function tokensForViewer(campaignId: string, mapId: string | null, canSee: (token: TokenRow) => boolean): Promise<TokenRow[]> {
  const rows = mapId
    ? await db.select().from(tokens).where(and(eq(tokens.campaignId, campaignId), eq(tokens.mapId, mapId)))
    : await db.select().from(tokens).where(eq(tokens.campaignId, campaignId));
  return rows.filter(canSee);
}

export async function tokensByIds(ids: string[]): Promise<TokenRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(tokens).where(inArray(tokens.id, ids));
}
