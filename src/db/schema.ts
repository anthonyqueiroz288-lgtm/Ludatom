import { customType, index, integer, jsonb, bigserial, boolean, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type {
  AssetKind,
  CampaignRole,
  CampaignSettings,
  CombatCondition,
  DiceResult,
  FogState,
  GlobalRole,
  LayerKind,
  MapLayerDef,
  MapShape,
  MapSettings,
  MemberPermissions,
  SheetData,
  SheetSchema,
} from "@/lib/types";

/** bytea column used for user uploads, encrypted blobs and backups. */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

const now = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const touched = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash"),
    displayName: text("display_name").notNull(),
    handle: text("handle").notNull(),
    role: text("role").$type<GlobalRole>().default("user").notNull(),
    avatarUrl: text("avatar_url"),
    bio: text("bio"),
    locale: text("locale").default("pt-BR").notNull(),
    theme: text("theme").default("parchment").notNull(),
    settings: jsonb("settings").$type<Record<string, unknown>>().default({}).notNull(),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
    twoFactorSecret: text("two_factor_secret"),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [uniqueIndex("users_email_key").on(t.email), uniqueIndex("users_handle_key").on(t.handle)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: now(),
  },
  (t) => [uniqueIndex("sessions_token_key").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** email verification, password reset, invite tokens — all hashed at rest. */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"email_verify" | "password_reset">().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: now(),
  },
  (t) => [uniqueIndex("auth_tokens_hash_key").on(t.tokenHash), index("auth_tokens_user_idx").on(t.userId)],
);

export const oauthAccounts = pgTable(
  "oauth_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"google" | "discord">().notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    email: text("email"),
    createdAt: now(),
  },
  (t) => [uniqueIndex("oauth_provider_account_key").on(t.provider, t.providerAccountId)],
);

/** Friend requests, accepted friendships and blocks. */
export const relationships = pgTable(
  "relationships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requesterId: uuid("requester_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    status: text("status").$type<"pending" | "accepted" | "blocked">().notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [uniqueIndex("relationships_pair_key").on(t.requesterId, t.addresseeId), index("relationships_addressee_idx").on(t.addresseeId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    ip: text("ip"),
    createdAt: now(),
  },
  (t) => [index("audit_actor_idx").on(t.actorId), index("audit_action_idx").on(t.action)],
);

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().default({}).notNull(),
  updatedAt: touched(),
});

/* ------------------------------------------------------------------ */
/* Uploads                                                             */
/* ------------------------------------------------------------------ */

export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    data: bytea("data").notNull(),
    createdAt: now(),
  },
  (t) => [index("uploads_owner_idx").on(t.ownerId)],
);

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

export const gameSystems = pgTable(
  "game_systems",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    diceStyle: text("dice_style").default("classic").notNull(),
    defaultSheetSchema: jsonb("default_sheet_schema").$type<SheetSchema | null>(),
    isPreset: boolean("is_preset").default(false).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: now(),
  },
  (t) => [uniqueIndex("game_systems_slug_key").on(t.slug)],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    coverUrl: text("cover_url"),
    systemId: uuid("system_id").references(() => gameSystems.id, { onDelete: "set null" }),
    systemName: text("system_name").default("Sistema próprio").notNull(),
    visibility: text("visibility").$type<"private" | "public">().default("private").notNull(),
    joinPasswordHash: text("join_password_hash"),
    maxPlayers: integer("max_players").default(20).notNull(),
    settings: jsonb("settings").$type<CampaignSettings>().notNull(),
    activeMapId: uuid("active_map_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("campaigns_owner_idx").on(t.ownerId), index("campaigns_visibility_idx").on(t.visibility)],
);

export const campaignMembers = pgTable(
  "campaign_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<CampaignRole>().default("player").notNull(),
    permissions: jsonb("permissions").$type<MemberPermissions>().notNull(),
    status: text("status").$type<"active" | "pending" | "waiting">().default("active").notNull(),
    characterId: uuid("character_id"),
    joinedAt: now(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("campaign_member_key").on(t.campaignId, t.userId), index("campaign_member_user_idx").on(t.userId)],
);

export const campaignInvites = pgTable(
  "campaign_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    role: text("role").$type<CampaignRole>().default("player").notNull(),
    maxUses: integer("max_uses").default(0).notNull(),
    uses: integer("uses").default(0).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: now(),
  },
  (t) => [uniqueIndex("campaign_invites_code_key").on(t.code)],
);

/** Durable event log powering realtime sync and reconnect recovery. */
export const roomEvents = pgTable(
  "room_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: now(),
  },
  (t) => [index("room_events_campaign_idx").on(t.campaignId, t.id)],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "set null" }),
    channel: text("channel").default("public").notNull(),
    recipientId: uuid("recipient_id").references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: now(),
  },
  (t) => [index("chat_campaign_idx").on(t.campaignId, t.createdAt), index("chat_recipient_idx").on(t.recipientId)],
);

export const presence = pgTable(
  "presence",
  {
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    connectionId: text("connection_id").notNull(),
    status: text("status").$type<"online" | "idle" | "offline">().default("online").notNull(),
    cursor: integer("cursor").default(0).notNull(),
    lastSeenAt: touched(),
  },
  (t) => [uniqueIndex("presence_key").on(t.campaignId, t.userId)],
);

/* ------------------------------------------------------------------ */
/* Maps & tokens                                                       */
/* ------------------------------------------------------------------ */

export const maps = pgTable(
  "maps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    width: integer("width").default(24).notNull(),
    height: integer("height").default(16).notNull(),
    layers: jsonb("layers").$type<MapLayerDef[]>().notNull(),
    shapes: jsonb("shapes").$type<MapShape[]>().default([]).notNull(),
    fog: jsonb("fog").$type<FogState>().notNull(),
    settings: jsonb("settings").$type<MapSettings>().notNull(),
    scene3d: jsonb("scene_3d").$type<Record<string, unknown>>().default({}).notNull(),
    isTemplate: boolean("is_template").default(false).notNull(),
    isPublic: boolean("is_public").default(false).notNull(),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    category: text("category").default("generic").notNull(),
    license: text("license").default("CC-BY-4.0").notNull(),
    authorName: text("author_name"),
    version: integer("version").default(1).notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("maps_campaign_idx").on(t.campaignId), index("maps_public_idx").on(t.isPublic)],
);

export const tokens = pgTable(
  "tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    mapId: uuid("map_id").notNull().references(() => maps.id, { onDelete: "cascade" }),
    characterId: uuid("character_id"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    kind: text("kind").$type<"pc" | "npc" | "monster" | "object">().default("npc").notNull(),
    imageUrl: text("image_url"),
    color: text("color").default("#c9a227").notNull(),
    x: real("x").default(1).notNull(),
    y: real("y").default(1).notNull(),
    size: real("size").default(1).notNull(),
    rotation: real("rotation").default(0).notNull(),
    layer: text("layer").$type<LayerKind>().default("tokens").notNull(),
    zIndex: integer("z_index").default(0).notNull(),
    vision: jsonb("vision").$type<{ radius: number; enabled: boolean; darkvision: number; angle?: number; dim: number; bright: number }>().notNull(),
    bars: jsonb("bars").$type<{ hp?: number; maxHp?: number; resource?: number; maxResource?: number; label?: string }>().default({}).notNull(),
    conditions: jsonb("conditions").$type<CombatCondition[]>().default([]).notNull(),
    /** NPC AI configuration, evaluated by the server. */
    ai: jsonb("ai").$type<Record<string, unknown>>().default({}).notNull(),
    permissions: jsonb("permissions").$type<{ move: "owner" | "gm" | "all"; view: "all" | "gm" | "owner" }>().notNull(),
    hiddenFromPlayers: boolean("hidden_from_players").default(false).notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("tokens_map_idx").on(t.mapId), index("tokens_campaign_idx").on(t.campaignId)],
);

/* ------------------------------------------------------------------ */
/* Characters, sheets and inventory                                    */
/* ------------------------------------------------------------------ */

export const sheetTemplates = pgTable(
  "sheet_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    schema: jsonb("schema").$type<SheetSchema>().notNull(),
    isPublic: boolean("is_public").default(false).notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("sheet_templates_campaign_idx").on(t.campaignId)],
);

export const characters = pgTable(
  "characters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    templateId: uuid("template_id").references(() => sheetTemplates.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    kind: text("kind").$type<"pc" | "npc" | "monster" | "creature" | "vehicle" | "organization">().default("pc").notNull(),
    imageUrl: text("image_url"),
    data: jsonb("data").$type<SheetData>().default({}).notNull(),
    lockedFields: jsonb("locked_fields").$type<string[]>().default([]).notNull(),
    notes: text("notes").default("").notNull(),
    isPrivate: boolean("is_private").default(false).notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("characters_campaign_idx").on(t.campaignId), index("characters_owner_idx").on(t.ownerId)],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    category: text("category").default("misc").notNull(),
    description: text("description").default("").notNull(),
    weight: real("weight").default(0).notNull(),
    volume: real("volume").default(0).notNull(),
    capacity: real("capacity").default(0).notNull(),
    isContainer: boolean("is_container").default(false).notNull(),
    imageUrl: text("image_url"),
    data: jsonb("data").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: now(),
  },
  (t) => [index("items_campaign_idx").on(t.campaignId)],
);

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    characterId: uuid("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    quantity: integer("quantity").default(1).notNull(),
    containerId: uuid("container_id"),
    equipped: boolean("equipped").default(false).notNull(),
    notes: text("notes"),
    createdAt: now(),
  },
  (t) => [index("inventory_character_idx").on(t.characterId)],
);

/* ------------------------------------------------------------------ */
/* Dice log                                                            */
/* ------------------------------------------------------------------ */

export const diceRolls = pgTable(
  "dice_rolls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "set null" }),
    formula: text("formula").notNull(),
    result: jsonb("result").$type<DiceResult>().notNull(),
    label: text("label"),
    mode: text("mode").$type<"public" | "private" | "gm">().default("public").notNull(),
    createdAt: now(),
  },
  (t) => [index("dice_campaign_idx").on(t.campaignId)],
);

/* ------------------------------------------------------------------ */
/* Combat                                                              */
/* ------------------------------------------------------------------ */

export const encounters = pgTable(
  "encounters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    mapId: uuid("map_id").references(() => maps.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    round: integer("round").default(0).notNull(),
    turnIndex: integer("turn_index").default(0).notNull(),
    isActive: boolean("is_active").default(false).notNull(),
    settings: jsonb("settings").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("encounters_campaign_idx").on(t.campaignId)],
);

export const combatants = pgTable(
  "combatants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    encounterId: uuid("encounter_id").notNull().references(() => encounters.id, { onDelete: "cascade" }),
    tokenId: uuid("token_id").references(() => tokens.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    initiative: real("initiative").default(0).notNull(),
    hp: integer("hp").default(0).notNull(),
    maxHp: integer("max_hp").default(0).notNull(),
    ac: integer("ac"),
    conditions: jsonb("conditions").$type<CombatCondition[]>().default([]).notNull(),
    notes: text("notes"),
    isVisible: boolean("is_visible").default(true).notNull(),
    sortIndex: integer("sort_index").default(0).notNull(),
  },
  (t) => [index("combatants_encounter_idx").on(t.encounterId)],
);

/* ------------------------------------------------------------------ */
/* GM tools                                                            */
/* ------------------------------------------------------------------ */

export const journalEntries = pgTable(
  "journal_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    body: text("body").default("").notNull(),
    kind: text("kind").$type<"note" | "handout" | "clue" | "quest" | "secret" | "timeline" | "npc" | "location">().default("note").notNull(),
    visibility: text("visibility").$type<"gm" | "players" | "public">().default("gm").notNull(),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    pinned: boolean("pinned").default(false).notNull(),
    imageUrl: text("image_url"),
    externalId: text("external_id"),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("journal_campaign_idx").on(t.campaignId)],
);

export const scheduledEvents = pgTable(
  "scheduled_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").default("").notNull(),
    kind: text("kind").$type<"scare" | "ambient" | "spawn" | "message" | "reveal" | "audio">().default("message").notNull(),
    triggerAt: timestamp("trigger_at", { withTimezone: true }),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: now(),
  },
  (t) => [index("scheduled_campaign_idx").on(t.campaignId)],
);

/** Full campaign snapshots for version recovery and backups. */
export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    kind: text("kind").$type<"manual" | "auto" | "pre-restore">().default("manual").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    sizeBytes: integer("size_bytes").default(0).notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: now(),
  },
  (t) => [index("snapshots_campaign_idx").on(t.campaignId)],
);

/* ------------------------------------------------------------------ */
/* Library, community and moderation                                   */
/* ------------------------------------------------------------------ */

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AssetKind>().notNull(),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    url: text("url").notNull(),
    thumbnailUrl: text("thumbnail_url"),
    category: text("category").default("generic").notNull(),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    license: text("license").default("CC-BY-4.0").notNull(),
    authorName: text("author_name"),
    source: text("source").$type<"seed" | "upload" | "generated" | "published">().default("upload").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().default({}).notNull(),
    isPublic: boolean("is_public").default(false).notNull(),
    favourites: integer("favourites").default(0).notNull(),
    ratingSum: integer("rating_sum").default(0).notNull(),
    ratingCount: integer("rating_count").default(0).notNull(),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("assets_public_idx").on(t.isPublic), index("assets_owner_idx").on(t.ownerId), index("assets_kind_idx").on(t.kind)],
);

export const assetFavorites = pgTable(
  "asset_favorites",
  {
    assetId: uuid("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: now(),
  },
  (t) => [uniqueIndex("asset_favorite_key").on(t.assetId, t.userId)],
);

export const assetRatings = pgTable(
  "asset_ratings",
  {
    assetId: uuid("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    createdAt: now(),
  },
  (t) => [uniqueIndex("asset_rating_key").on(t.assetId, t.userId)],
);

export const assetComments = pgTable(
  "asset_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assetId: uuid("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: now(),
  },
  (t) => [index("asset_comments_asset_idx").on(t.assetId)],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: uuid("reporter_id").references(() => users.id, { onDelete: "set null" }),
    targetType: text("target_type").$type<"asset" | "user" | "comment" | "campaign">().notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason").notNull(),
    details: text("details").default("").notNull(),
    status: text("status").$type<"open" | "dismissed" | "actioned">().default("open").notNull(),
    resolutionNotes: text("resolution_notes"),
    handledBy: uuid("handled_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index("reports_status_idx").on(t.status)],
);

/* ------------------------------------------------------------------ */
/* Integrations: Obsidian + AI                                         */
/* ------------------------------------------------------------------ */

export const obsidianConfigs = pgTable(
  "obsidian_configs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    vaultName: text("vault_name"),
    folder: text("folder").default("Ludatom").notNull(),
    mapping: jsonb("mapping").$type<Record<string, boolean>>().default({}).notNull(),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: now(),
  },
  (t) => [index("obsidian_user_idx").on(t.userId), uniqueIndex("obsidian_token_key").on(t.tokenHash)],
);

export const obsidianLinks = pgTable(
  "obsidian_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    configId: uuid("config_id").notNull().references(() => obsidianConfigs.id, { onDelete: "cascade" }),
    entryId: uuid("entry_id").references(() => journalEntries.id, { onDelete: "cascade" }),
    externalPath: text("external_path").notNull(),
    contentHash: text("content_hash").notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).defaultNow().notNull(),
    direction: text("direction").$type<"push" | "pull">().default("push").notNull(),
  },
  (t) => [uniqueIndex("obsidian_link_key").on(t.configId, t.externalPath)],
);

export const obsidianSyncLogs = pgTable(
  "obsidian_sync_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    configId: uuid("config_id").notNull().references(() => obsidianConfigs.id, { onDelete: "cascade" }),
    pushed: integer("pushed").default(0).notNull(),
    pulled: integer("pulled").default(0).notNull(),
    conflicts: integer("conflicts").default(0).notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: now(),
  },
  (t) => [index("obsidian_log_config_idx").on(t.configId)],
);

export const aiGenerations = pgTable(
  "ai_generations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    prompt: text("prompt").notNull(),
    status: text("status").$type<"pending" | "succeeded" | "failed">().default("pending").notNull(),
    assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
    error: text("error"),
    createdAt: now(),
  },
  (t) => [index("ai_generations_user_idx").on(t.userId)],
);
