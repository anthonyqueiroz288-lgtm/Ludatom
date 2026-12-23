/** Zod schemas for every table/session command. Mirrors the API contract in docs/API.md. */
import { z } from "zod";
import { sheetSchemaZ } from "@/lib/validation";

export const pointSchema = z.object({ x: z.number().min(-100).max(4000), y: z.number().min(-100).max(4000) });

export const visionSchema = z.object({
  radius: z.number().min(0).max(120),
  enabled: z.boolean().default(true),
  darkvision: z.number().min(0).max(120).default(0),
  dim: z.number().min(0).max(120).default(2),
  bright: z.number().min(0).max(120).default(6),
  angle: z.number().min(0).max(360).optional(),
});

export const barsSchema = z.object({
  hp: z.number().optional(),
  maxHp: z.number().optional(),
  resource: z.number().optional(),
  maxResource: z.number().optional(),
  label: z.string().max(40).optional(),
});

export const conditionSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(60),
  rounds: z.number().int().nullable().optional(),
  icon: z.string().max(8).optional(),
});

export const tokenPermissionsSchema = z.object({
  move: z.enum(["owner", "gm", "all"]),
  view: z.enum(["all", "gm", "owner"]),
});

export const aiSchema = z.object({
  enabled: z.boolean().default(false),
  behavior: z.enum(["idle", "patrol", "listen", "investigate", "chase", "horde"]).default("idle"),
  senses: z.number().min(1).max(60).default(8),
  aggression: z.number().min(0).max(1).default(0.5),
  speed: z.number().min(0.25).max(4).default(1),
  route: z.array(z.tuple([z.number(), z.number()])).max(50).optional(),
  routeIndex: z.number().int().min(0).optional(),
});

export const shapeSchema = z.object({
  id: z.string().min(1).max(60),
  kind: z.enum(["wall", "door", "secretDoor", "window", "stairs", "terrain", "object", "text", "light", "area"]),
  layer: z.enum(["background", "terrain", "walls", "objects", "tokens", "lighting", "gm", "notes"]),
  points: z.array(z.tuple([z.number(), z.number()])).max(200).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().optional(),
  h: z.number().optional(),
  color: z.string().max(40).optional(),
  fill: z.string().max(40).optional(),
  stroke: z.number().optional(),
  blocksLight: z.boolean().optional(),
  blocksMove: z.boolean().optional(),
  open: z.boolean().optional(),
  secret: z.boolean().optional(),
  label: z.string().max(200).optional(),
  imageUrl: z.string().max(500).optional(),
  icon: z.string().max(8).optional(),
  radius: z.number().min(0).max(200).optional(),
  intensity: z.number().min(0).max(2).optional(),
  flicker: z.boolean().optional(),
  areaKind: z.enum(["reveal", "hide", "difficultTerrain", "hazard", "note"]).optional(),
});

export const layerSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(60),
  kind: z.enum(["background", "terrain", "walls", "objects", "tokens", "lighting", "gm", "notes"]),
  visible: z.boolean(),
  locked: z.boolean(),
  opacity: z.number().min(0).max(1),
});

export const fogSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(["manual", "auto"]),
  revealed: z.array(z.string().max(20)).max(20000),
  shared: z.boolean(),
});

export const mapSettingsSchema = z.object({
  gridType: z.enum(["square", "hex", "none"]),
  gridSize: z.number().min(10).max(400),
  showGrid: z.boolean(),
  backgroundUrl: z.string().max(500).optional(),
  backgroundColor: z.string().max(40).optional(),
  wallsBlockMovement: z.boolean(),
  diagonalCost: z.union([z.literal(1), z.literal(1.5)]),
});

const sheetValue = z.union([z.string().max(20000), z.number(), z.boolean(), z.array(z.string().max(500)).max(200), z.null()]);

export const commandSchema = z.discriminatedUnion("type", [
  /* ---------------------------- maps ---------------------------- */
  z.object({
    type: z.literal("map.create"),
    name: z.string().trim().min(1).max(90),
    width: z.number().int().min(4).max(200).default(24),
    height: z.number().int().min(4).max(200).default(16),
    backgroundUrl: z.string().max(500).optional(),
    gridType: z.enum(["square", "hex", "none"]).optional(),
  }),
  z.object({
    type: z.literal("map.update"),
    mapId: z.string().uuid(),
    patch: z.object({
      name: z.string().trim().min(1).max(90).optional(),
      description: z.string().max(2000).optional(),
      width: z.number().int().min(4).max(200).optional(),
      height: z.number().int().min(4).max(200).optional(),
      layers: z.array(layerSchema).max(20).optional(),
      shapes: z.array(shapeSchema).max(3000).optional(),
      settings: mapSettingsSchema.partial().optional(),
      fog: fogSchema.optional(),
      category: z.string().max(40).optional(),
      tags: z.array(z.string().max(30)).max(20).optional(),
    }),
  }),
  z.object({
    type: z.literal("map.fog"),
    mapId: z.string().uuid(),
    action: z.enum(["reveal", "hide", "reset", "mode", "toggle"]),
    cells: z.array(z.string().max(20)).max(20000).optional(),
    rect: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
    mode: z.enum(["manual", "auto"]).optional(),
  }),
  z.object({ type: z.literal("map.delete"), mapId: z.string().uuid() }),
  z.object({
    type: z.literal("map.import"),
    libraryMapId: z.string().uuid(),
    name: z.string().trim().min(1).max(90).optional(),
  }),
  z.object({ type: z.literal("map.duplicate"), mapId: z.string().uuid(), name: z.string().trim().min(1).max(90).optional() }),
  z.object({ type: z.literal("scene.set"), mapId: z.string().uuid() }),

  /* --------------------------- tokens --------------------------- */
  z.object({
    type: z.literal("token.create"),
    mapId: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    kind: z.enum(["pc", "npc", "monster", "object"]).default("npc"),
    x: z.number(),
    y: z.number(),
    size: z.number().min(0.5).max(8).optional(),
    imageUrl: z.string().max(500).optional().nullable(),
    color: z.string().max(20).optional(),
    ownerId: z.string().uuid().nullable().optional(),
    characterId: z.string().uuid().nullable().optional(),
    vision: visionSchema.optional(),
    bars: barsSchema.optional(),
    permissions: tokenPermissionsSchema.optional(),
    hiddenFromPlayers: z.boolean().optional(),
    ai: aiSchema.optional(),
  }),
  z.object({ type: z.literal("token.move"), tokenId: z.string().uuid(), x: z.number(), y: z.number() }),
  z.object({
    type: z.literal("token.update"),
    tokenId: z.string().uuid(),
    patch: z.object({
      name: z.string().trim().min(1).max(80).optional(),
      imageUrl: z.string().max(500).nullable().optional(),
      color: z.string().max(20).optional(),
      size: z.number().min(0.5).max(8).optional(),
      rotation: z.number().min(-360).max(360).optional(),
      vision: visionSchema.partial().optional(),
      bars: barsSchema.optional(),
      conditions: z.array(conditionSchema).max(30).optional(),
      permissions: tokenPermissionsSchema.partial().optional(),
      hiddenFromPlayers: z.boolean().optional(),
      ai: aiSchema.partial().optional(),
      ownerId: z.string().uuid().nullable().optional(),
      characterId: z.string().uuid().nullable().optional(),
    }),
  }),
  z.object({ type: z.literal("token.delete"), tokenId: z.string().uuid() }),

  /* ---------------------------- dice ---------------------------- */
  z.object({
    type: z.literal("dice.roll"),
    formula: z.string().trim().min(1).max(120),
    mode: z.enum(["public", "private", "gm"]).default("public"),
    label: z.string().max(120).optional(),
    characterId: z.string().uuid().nullable().optional(),
  }),

  /* ---------------------------- chat ---------------------------- */
  z.object({
    type: z.literal("chat.send"),
    body: z.string().trim().min(1).max(2000),
    channel: z.string().max(30).default("public"),
    recipientId: z.string().uuid().nullable().optional(),
    characterId: z.string().uuid().nullable().optional(),
  }),

  /* ---------------------- characters/sheets ---------------------- */
  z.object({
    type: z.literal("character.create"),
    name: z.string().trim().min(1).max(90),
    kind: z.enum(["pc", "npc", "monster", "creature", "vehicle", "organization"]).default("pc"),
    templateId: z.string().uuid().nullable().optional(),
    ownerId: z.string().uuid().nullable().optional(),
    imageUrl: z.string().max(500).nullable().optional(),
    data: z.record(z.string(), sheetValue).optional(),
  }),
  z.object({
    type: z.literal("character.update"),
    characterId: z.string().uuid(),
    patch: z.object({
      name: z.string().trim().min(1).max(90).optional(),
      kind: z.enum(["pc", "npc", "monster", "creature", "vehicle", "organization"]).optional(),
      imageUrl: z.string().max(500).nullable().optional(),
      data: z.record(z.string(), sheetValue).optional(),
      notes: z.string().max(20000).optional(),
      lockedFields: z.array(z.string().max(60)).max(200).optional(),
      isPrivate: z.boolean().optional(),
      templateId: z.string().uuid().nullable().optional(),
      ownerId: z.string().uuid().nullable().optional(),
    }),
  }),
  z.object({ type: z.literal("character.delete"), characterId: z.string().uuid() }),
  z.object({
    type: z.literal("template.save"),
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(90),
    description: z.string().max(1000).optional(),
    schema: sheetSchemaZ,
    isPublic: z.boolean().optional(),
  }),
  z.object({ type: z.literal("template.delete"), id: z.string().uuid() }),

  /* -------------------------- inventory -------------------------- */
  z.object({
    type: z.literal("inventory.add"),
    characterId: z.string().uuid(),
    name: z.string().trim().min(1).max(90),
    category: z.string().max(40).optional(),
    quantity: z.number().int().min(1).max(9999).optional(),
    weight: z.number().min(0).max(10000).optional(),
    volume: z.number().min(0).max(10000).optional(),
    description: z.string().max(2000).optional(),
    data: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])).optional(),
    containerId: z.string().uuid().nullable().optional(),
    equipped: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("inventory.update"),
    inventoryItemId: z.string().uuid(),
    quantity: z.number().int().min(0).max(9999).optional(),
    equipped: z.boolean().optional(),
    containerId: z.string().uuid().nullable().optional(),
  }),
  z.object({ type: z.literal("inventory.remove"), inventoryItemId: z.string().uuid() }),
  z.object({
    type: z.literal("inventory.transfer"),
    inventoryItemId: z.string().uuid(),
    toCharacterId: z.string().uuid(),
    quantity: z.number().int().min(1).max(9999).optional(),
  }),

  /* --------------------------- combat --------------------------- */
  z.object({
    type: z.literal("combat.start"),
    mapId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1).max(90).default("Encontro"),
  }),
  z.object({
    type: z.literal("combat.add"),
    encounterId: z.string().uuid(),
    tokenId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1).max(90),
    initiative: z.number().min(-99).max(999).default(0),
    hp: z.number().int().min(-999).max(99999).optional(),
    maxHp: z.number().int().min(0).max(99999).optional(),
    ac: z.number().int().min(-99).max(999).optional(),
    isVisible: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("combat.update"),
    combatantId: z.string().uuid(),
    patch: z.object({
      name: z.string().trim().min(1).max(90).optional(),
      initiative: z.number().min(-99).max(999).optional(),
      hp: z.number().int().min(-999).max(99999).optional(),
      maxHp: z.number().int().min(0).max(99999).optional(),
      ac: z.number().int().min(-99).max(999).nullable().optional(),
      conditions: z.array(conditionSchema).max(30).optional(),
      notes: z.string().max(2000).optional(),
      isVisible: z.boolean().optional(),
    }),
  }),
  z.object({ type: z.literal("combat.remove"), combatantId: z.string().uuid() }),
  z.object({ type: z.literal("combat.next"), encounterId: z.string().uuid(), direction: z.union([z.literal(1), z.literal(-1)]).default(1) }),
  z.object({ type: z.literal("combat.end"), encounterId: z.string().uuid() }),

  /* --------------------------- journal --------------------------- */
  z.object({
    type: z.literal("journal.save"),
    id: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(140),
    body: z.string().max(100000).default(""),
    kind: z.enum(["note", "handout", "clue", "quest", "secret", "timeline", "npc", "location"]).default("note"),
    visibility: z.enum(["gm", "players", "public"]).default("gm"),
    tags: z.array(z.string().max(30)).max(20).optional(),
    pinned: z.boolean().optional(),
    imageUrl: z.string().max(500).nullable().optional(),
  }),
  z.object({ type: z.literal("journal.delete"), id: z.string().uuid() }),

  /* -------------------------- events (GM) ------------------------ */
  z.object({
    type: z.literal("event.schedule"),
    title: z.string().trim().min(1).max(140),
    description: z.string().max(2000).optional(),
    kind: z.enum(["scare", "ambient", "spawn", "message", "reveal", "audio"]).default("message"),
    triggerAt: z.string().datetime().nullable().optional(),
    payload: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({ type: z.literal("event.trigger"), id: z.string().uuid() }),
  z.object({ type: z.literal("event.delete"), id: z.string().uuid() }),

  /* -------------------------- members ---------------------------- */
  z.object({
    type: z.literal("member.invite"),
    role: z.enum(["gm", "player", "spectator"]).default("player"),
    maxUses: z.number().int().min(0).max(100).default(0),
    expiresInHours: z.number().int().min(1).max(24 * 30).optional(),
  }),
  z.object({
    type: z.literal("member.update"),
    userId: z.string().uuid(),
    patch: z.object({
      role: z.enum(["gm", "player", "spectator"]).optional(),
      status: z.enum(["active", "pending", "waiting"]).optional(),
      characterId: z.string().uuid().nullable().optional(),
      permissions: z
        .object({
          moveOwnTokens: z.boolean().optional(),
          editOwnSheets: z.boolean().optional(),
          useDice: z.boolean().optional(),
          useChat: z.boolean().optional(),
          useVoice: z.boolean().optional(),
          drawMaps: z.boolean().optional(),
          controlNpcs: z.boolean().optional(),
          revealFog: z.boolean().optional(),
          manageCombat: z.boolean().optional(),
          useGmTools: z.boolean().optional(),
          invitePlayers: z.boolean().optional(),
        })
        .optional(),
    }),
  }),
  z.object({ type: z.literal("member.remove"), userId: z.string().uuid() }),

  /* ------------------------- snapshots --------------------------- */
  z.object({ type: z.literal("snapshot.create"), label: z.string().trim().max(90).optional() }),
  z.object({ type: z.literal("snapshot.restore"), snapshotId: z.string().uuid() }),

  /* ---------------------- AI / audio / voice --------------------- */
  z.object({ type: z.literal("ai.step"), mapId: z.string().uuid() }),
  z.object({
    type: z.literal("audio.trigger"),
    sound: z.string().max(40),
    x: z.number().nullable().optional(),
    y: z.number().nullable().optional(),
    mapId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    type: z.literal("voice.signal"),
    targetUserId: z.string().uuid(),
    data: z.record(z.string(), z.unknown()),
  }),

  /* ------------------------- settings ---------------------------- */
  z.object({ type: z.literal("settings.update"), patch: z.record(z.string(), z.unknown()) }),
]);

export type Command = z.infer<typeof commandSchema>;
export type CommandType = Command["type"];
