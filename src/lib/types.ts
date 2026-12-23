/**
 * LUDATOM — shared domain types.
 * Pure types only (no runtime imports) so they can be used by the DB schema,
 * API routes, server logic and client components alike.
 */

export type GlobalRole = "superadmin" | "admin" | "moderator" | "user";
export type CampaignRole = "gm" | "player" | "spectator";

export const GLOBAL_ROLES: GlobalRole[] = ["superadmin", "admin", "moderator", "user"];
export const CAMPAIGN_ROLES: CampaignRole[] = ["gm", "player", "spectator"];

export type GridType = "square" | "hex" | "none";
export type LayerKind =
  | "background"
  | "terrain"
  | "walls"
  | "objects"
  | "tokens"
  | "lighting"
  | "gm"
  | "notes";

export interface MapLayerDef {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number;
}

/** A single element on a map. Kept in one shape union stored as JSON so maps stay portable. */
export type MapShapeKind =
  | "wall"
  | "door"
  | "secretDoor"
  | "window"
  | "stairs"
  | "terrain"
  | "object"
  | "text"
  | "light"
  | "area";

export interface MapShape {
  id: string;
  kind: MapShapeKind;
  layer: LayerKind;
  /** Polyline / polygon points in grid-cell units. */
  points?: [number, number][];
  /** Rect helper for object/text/light placement (cell units). */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  color?: string;
  fill?: string;
  stroke?: number;
  blocksLight?: boolean;
  blocksMove?: boolean;
  /** Doors/windows: opened state. */
  open?: boolean;
  /** Secret doors: revealed to players? */
  secret?: boolean;
  label?: string;
  imageUrl?: string;
  icon?: string;
  /** Light values */
  radius?: number;
  intensity?: number;
  flicker?: boolean;
  /** Area effects / GM areas */
  areaKind?: "reveal" | "hide" | "difficultTerrain" | "hazard" | "note";
}

export interface FogState {
  enabled: boolean;
  mode: "manual" | "auto";
  /** Grid cells permanently discovered ("cx:cy"). */
  revealed: string[];
  /** When true every token shares the union of all player visions. */
  shared: boolean;
}

export interface MapSettings {
  gridType: GridType;
  gridSize: number;
  showGrid: boolean;
  backgroundUrl?: string;
  backgroundColor?: string;
  wallsBlockMovement: boolean;
  diagonalCost: 1 | 1.5;
}

/* ------------------------------------------------------------------ */
/* Permissions                                                         */
/* ------------------------------------------------------------------ */

export interface MemberPermissions {
  moveOwnTokens: boolean;
  editOwnSheets: boolean;
  useDice: boolean;
  useChat: boolean;
  useVoice: boolean;
  drawMaps: boolean;
  controlNpcs: boolean;
  revealFog: boolean;
  manageCombat: boolean;
  useGmTools: boolean;
  invitePlayers: boolean;
}

/* ------------------------------------------------------------------ */
/* Sheets                                                              */
/* ------------------------------------------------------------------ */

export type SheetFieldType =
  | "text"
  | "textarea"
  | "number"
  | "checkbox"
  | "select"
  | "bar"
  | "list"
  | "image";

export interface SheetFieldDef {
  id: string;
  label: string;
  type: SheetFieldType;
  options?: string[];
  defaultValue?: string | number | boolean;
  private?: boolean;
  max?: number;
  hint?: string;
}

export interface SheetSectionDef {
  id: string;
  title: string;
  fields: SheetFieldDef[];
}

export interface SheetSchema {
  sections: SheetSectionDef[];
}

export type SheetValue = string | number | boolean | string[] | null;
export type SheetData = Record<string, SheetValue>;

/* ------------------------------------------------------------------ */
/* Dice                                                                */
/* ------------------------------------------------------------------ */

export interface DiceTermResult {
  sides: number;
  rolls: number[];
  kept: number[];
  dropped: number[];
}

export interface DiceResult {
  formula: string;
  terms: DiceTermResult[];
  modifier: number;
  total: number;
  mode: "public" | "private" | "gm";
}

/* ------------------------------------------------------------------ */
/* Realtime events                                                     */
/* ------------------------------------------------------------------ */

export type RoomEventType =
  | "token.created"
  | "token.moved"
  | "token.updated"
  | "token.deleted"
  | "map.updated"
  | "map.fog"
  | "dice.rolled"
  | "chat.message"
  | "combat.updated"
  | "character.updated"
  | "inventory.updated"
  | "journal.updated"
  | "scene.changed"
  | "member.updated"
  | "presence.updated"
  | "voice.signal"
  | "audio.trigger"
  | "session.saved"
  | "system.notice";

export interface RoomEvent {
  id: number;
  campaignId: string;
  type: RoomEventType | string;
  payload: Record<string, unknown>;
  actorId: string | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Library / community                                                 */
/* ------------------------------------------------------------------ */

export type AssetKind =
  | "map"
  | "token"
  | "object"
  | "texture"
  | "illustration"
  | "scenario"
  | "audio";

/* ------------------------------------------------------------------ */
/* Combat                                                              */
/* ------------------------------------------------------------------ */

export interface CombatCondition {
  id: string;
  name: string;
  rounds?: number | null;
  icon?: string;
}

/* ------------------------------------------------------------------ */
/* Survival modules                                                    */
/* ------------------------------------------------------------------ */

export const SURVIVAL_MODULES = [
  "hunger",
  "thirst",
  "sleep",
  "temperature",
  "bleeding",
  "fracture",
  "infection",
  "disease",
  "hygiene",
  "stress",
  "mentalHealth",
] as const;
export type SurvivalModule = (typeof SURVIVAL_MODULES)[number];

export interface CampaignSettings {
  /** Optional systems that a campaign can toggle on/off. */
  survival: Partial<Record<SurvivalModule, boolean>>;
  dice: {
    /** e.g. "classic" or "ultimos-dias" */
    style: string;
    animate3d: boolean;
    sound: boolean;
  };
  audio: {
    enabled: boolean;
    master: number;
    ambiance: string | null;
  };
  table: {
    visionMode: "individual" | "shared";
    requireApproval: boolean;
    allowSpectators: boolean;
    gridSnap: boolean;
  };
  combat: {
    trackInitiative: boolean;
    autoRoundAdvance: boolean;
  };
}
