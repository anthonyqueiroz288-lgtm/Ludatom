/**
 * Command dispatcher for the session/table. All mutations funnel through here so
 * authorization, validation and event publication stay in one auditable place.
 */
import { HttpError } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/session";
import { getCampaignAccess } from "@/lib/campaigns";
import { formatZodError } from "@/lib/validation";
import { commandSchema } from "./schemas";
import type { Command } from "./schemas";
import * as session from "./session";
import * as play from "./play";

export type CommandOutput = Record<string, unknown>;

export async function runCommand(actor: SessionUser, campaignId: string, input: unknown): Promise<CommandOutput> {
  const parsed = commandSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, formatZodError(parsed.error));
  const command: Command = parsed.data;

  const access = await getCampaignAccess(campaignId, actor, { requireMember: true });
  if (!access.isMember) throw new HttpError(403, "Entre na campanha para interagir com a mesa.");

  switch (command.type) {
    /* maps */
    case "map.create":
      return session.mapCreate(access, actor, command);
    case "map.update":
      return session.mapUpdate(access, actor, command);
    case "map.fog":
      return session.mapFog(access, actor, command);
    case "map.delete":
      return session.mapDelete(access, actor, command);
    case "map.duplicate":
      return session.mapDuplicate(access, actor, command);
    case "map.import":
      return session.mapImport(access, actor, command);
    case "scene.set":
      return session.sceneSet(access, actor, command);
    /* tokens */
    case "token.create":
      return session.tokenCreate(access, actor, command);
    case "token.move":
      return session.tokenMove(access, actor, command);
    case "token.update":
      return session.tokenUpdate(access, actor, command);
    case "token.delete":
      return session.tokenDelete(access, actor, command);
    /* dice / chat / audio / voice / ai */
    case "dice.roll":
      return session.diceRoll(access, actor, command);
    case "chat.send":
      return session.chatSend(access, actor, command);
    case "audio.trigger":
      return session.audioTrigger(access, actor, command);
    case "voice.signal":
      return session.voiceSignal(access, actor, command);
    case "ai.step":
      return session.aiStep(access, actor, command);
    /* characters & sheets */
    case "character.create":
      return play.characterCreate(access, actor, command);
    case "character.update":
      return play.characterUpdate(access, actor, command);
    case "character.delete":
      return play.characterDelete(access, actor, command);
    case "template.save":
      return play.templateSave(access, actor, command);
    case "template.delete":
      return play.templateDelete(access, actor, command);
    /* inventory */
    case "inventory.add":
      return play.inventoryAdd(access, actor, command);
    case "inventory.update":
      return play.inventoryUpdate(access, actor, command);
    case "inventory.remove":
      return play.inventoryRemove(access, actor, command);
    case "inventory.transfer":
      return play.inventoryTransfer(access, actor, command);
    /* combat */
    case "combat.start":
      return play.combatStart(access, actor, command);
    case "combat.add":
      return play.combatAdd(access, actor, command);
    case "combat.update":
      return play.combatUpdate(access, actor, command);
    case "combat.remove":
      return play.combatRemove(access, actor, command);
    case "combat.next":
      return play.combatNext(access, actor, command);
    case "combat.end":
      return play.combatEnd(access, actor, command);
    /* journal & GM tools */
    case "journal.save":
      return play.journalSave(access, actor, command);
    case "journal.delete":
      return play.journalDelete(access, actor, command);
    case "event.schedule":
      return play.eventSchedule(access, actor, command);
    case "event.trigger":
      return play.eventTrigger(access, actor, command);
    case "event.delete":
      return play.eventDelete(access, actor, command);
    /* members */
    case "member.invite":
      return play.memberInvite(access, actor, command);
    case "member.update":
      return play.memberUpdate(access, actor, command);
    case "member.remove":
      return play.memberRemove(access, actor, command);
    /* snapshots & settings */
    case "snapshot.create":
      return play.snapshotCreate(access, actor, command);
    case "snapshot.restore":
      return play.snapshotRestore(access, actor, command);
    case "settings.update":
      return play.settingsUpdate(access, actor, command);
    default: {
      const exhaustive: never = command;
      throw new HttpError(400, `Comando desconhecido: ${JSON.stringify(exhaustive)}`);
    }
  }
}
