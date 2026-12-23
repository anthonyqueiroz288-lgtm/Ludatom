/**
 * Pure permission logic. Kept free of I/O so it can be unit tested and reused
 * on both the server (authoritative) and the client (UI affordances only).
 */
import type { CampaignRole, MemberPermissions, GlobalRole } from "./types";

export function defaultPermissions(role: CampaignRole): MemberPermissions {
  if (role === "gm") {
    return {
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
    };
  }
  if (role === "spectator") {
    return {
      moveOwnTokens: false,
      editOwnSheets: false,
      useDice: false,
      useChat: true,
      useVoice: false,
      drawMaps: false,
      controlNpcs: false,
      revealFog: false,
      manageCombat: false,
      useGmTools: false,
      invitePlayers: false,
    };
  }
  return {
    moveOwnTokens: true,
    editOwnSheets: true,
    useDice: true,
    useChat: true,
    useVoice: true,
    drawMaps: false,
    controlNpcs: false,
    revealFog: false,
    manageCombat: false,
    useGmTools: false,
    invitePlayers: false,
  };
}

export function mergePermissions(base: MemberPermissions, override: Partial<MemberPermissions> | null | undefined): MemberPermissions {
  return { ...base, ...(override ?? {}) };
}

export interface TokenLike {
  ownerId: string | null;
  characterId?: string | null;
  permissions: { move: "owner" | "gm" | "all"; view: "all" | "gm" | "owner" };
}

export interface ActorLike {
  userId: string;
  role: CampaignRole;
  permissions: MemberPermissions;
  characterId?: string | null;
  globalRole?: GlobalRole;
}

/** GM (and global staff on their own campaigns) can always do everything. */
export function isGm(actor: ActorLike): boolean {
  return actor.role === "gm";
}

export function canMoveToken(actor: ActorLike, token: TokenLike): boolean {
  if (isGm(actor)) return true;
  if (actor.permissions.controlNpcs && token.ownerId === null) return true;
  if (!actor.permissions.moveOwnTokens) return false;
  if (token.permissions.move === "gm") return false;
  if (token.permissions.move === "all") return true;
  if (token.ownerId && token.ownerId === actor.userId) return true;
  if (token.characterId && actor.characterId && token.characterId === actor.characterId) return true;
  return false;
}

export function canSeeToken(actor: ActorLike, token: TokenLike & { hiddenFromPlayers?: boolean }): boolean {
  if (isGm(actor)) return true;
  if (token.hiddenFromPlayers) return false;
  if (token.permissions.view === "all") return true;
  if (token.permissions.view === "gm") return false;
  return token.ownerId === actor.userId;
}

export function canEditCharacter(actor: ActorLike, ownerId: string | null): boolean {
  if (isGm(actor)) return true;
  if (!actor.permissions.editOwnSheets) return false;
  return ownerId === actor.userId;
}

export function canUseGmTools(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.useGmTools;
}

export function canEditMap(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.drawMaps;
}

export function canManageCombat(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.manageCombat;
}

export function canRevealFog(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.revealFog;
}

export function canInvite(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.invitePlayers;
}

export function canUseDice(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.useDice;
}

export function canChat(actor: ActorLike): boolean {
  return isGm(actor) || actor.permissions.useChat;
}

/** Global staff may inspect content for moderation, but not private campaign data. */
export function isGlobalStaff(role: GlobalRole | undefined): boolean {
  return role === "superadmin" || role === "admin" || role === "moderator";
}

export function canModerate(role: GlobalRole | undefined): boolean {
  return isGlobalStaff(role);
}

export function canAdminister(role: GlobalRole | undefined): boolean {
  return role === "superadmin" || role === "admin";
}
