/** Shape of the table state payload delivered to clients (all dates serialized as ISO strings). */
import type {
  CampaignRole,
  CampaignSettings,
  CombatCondition,
  DiceResult,
  FogState,
  GlobalRole,
  MapLayerDef,
  MapSettings,
  MapShape,
  MemberPermissions,
  SheetData,
  SheetSchema,
} from "./types";

export interface MemberSummary {
  userId: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  role: CampaignRole;
  status: "active" | "pending" | "waiting";
  characterId: string | null;
  permissions: MemberPermissions;
  joinedAt: string;
  isOwner: boolean;
}

export interface MapSummary {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  layers: MapLayerDef[];
  shapes: MapShape[];
  fog: FogState;
  settings: MapSettings;
  category: string;
  tags: string[];
  version: number;
  updatedAt: string;
}

export interface TokenSummary {
  id: string;
  mapId: string;
  characterId: string | null;
  ownerId: string | null;
  name: string;
  kind: "pc" | "npc" | "monster" | "object";
  imageUrl: string | null;
  color: string;
  x: number;
  y: number;
  size: number;
  rotation: number;
  vision: { radius: number; enabled: boolean; darkvision: number; dim: number; bright: number; angle?: number };
  bars: { hp?: number; maxHp?: number; resource?: number; maxResource?: number; label?: string };
  conditions: CombatCondition[];
  ai: Record<string, unknown>;
  permissions: { move: "owner" | "gm" | "all"; view: "all" | "gm" | "owner" };
  hiddenFromPlayers: boolean;
}

export interface CharacterSummary {
  id: string;
  ownerId: string | null;
  templateId: string | null;
  name: string;
  kind: "pc" | "npc" | "monster" | "creature" | "vehicle" | "organization";
  imageUrl: string | null;
  data: SheetData;
  lockedFields: string[];
  notes: string;
  isPrivate: boolean;
  updatedAt: string;
}

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  schema: SheetSchema;
  isPublic: boolean;
}

export interface InventoryEntry {
  id: string;
  characterId: string;
  itemId: string;
  name: string;
  category: string;
  description: string;
  quantity: number;
  weight: number;
  volume: number;
  containerId: string | null;
  equipped: boolean;
  data: Record<string, unknown>;
}

export interface JournalEntrySummary {
  id: string;
  authorId: string | null;
  title: string;
  body: string;
  kind: "note" | "handout" | "clue" | "quest" | "secret" | "timeline" | "npc" | "location";
  visibility: "gm" | "players" | "public";
  tags: string[];
  pinned: boolean;
  imageUrl: string | null;
  updatedAt: string;
}

export interface CombatantSummary {
  id: string;
  encounterId: string;
  tokenId: string | null;
  name: string;
  initiative: number;
  hp: number;
  maxHp: number;
  ac: number | null;
  conditions: CombatCondition[];
  notes: string | null;
  isVisible: boolean;
  sortIndex: number;
}

export interface EncounterSummary {
  id: string;
  mapId: string | null;
  name: string;
  round: number;
  turnIndex: number;
  isActive: boolean;
}

export interface DiceHistoryEntry {
  id: string;
  userId: string | null;
  displayName?: string;
  formula: string;
  label: string | null;
  mode: "public" | "private" | "gm";
  result: DiceResult;
  createdAt: string;
}

export interface ChatMessageSummary {
  id: string;
  userId: string | null;
  displayName: string;
  channel: string;
  recipientId: string | null;
  body: string;
  createdAt: string;
}

export interface ScheduledEventSummary {
  id: string;
  title: string;
  description: string;
  kind: string;
  triggerAt: string | null;
  executedAt: string | null;
}

export interface TableState {
  campaign: {
    id: string;
    ownerId: string;
    name: string;
    description: string;
    coverUrl: string | null;
    systemName: string;
    visibility: "private" | "public";
    maxPlayers: number;
    activeMapId: string | null;
    settings: CampaignSettings;
    createdAt: string;
  };
  me: {
    userId: string;
    displayName: string;
    role: CampaignRole;
    globalRole: GlobalRole;
    permissions: MemberPermissions;
    characterId: string | null;
    isMember: boolean;
  };
  members: MemberSummary[];
  maps: MapSummary[];
  tokens: TokenSummary[];
  characters: CharacterSummary[];
  templates: TemplateSummary[];
  inventory: InventoryEntry[];
  journal: JournalEntrySummary[];
  encounters: EncounterSummary[];
  combatants: CombatantSummary[];
  dice: DiceHistoryEntry[];
  chat: ChatMessageSummary[];
  scheduledEvents: ScheduledEventSummary[];
  snapshots: { id: string; label: string; kind: string; sizeBytes: number; createdAt: string }[];
  online: string[];
  cursor: number;
  serverTime: string;
}
