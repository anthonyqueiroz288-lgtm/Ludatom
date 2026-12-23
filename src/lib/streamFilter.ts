import type { RoomEvent } from "@/lib/types";

/**
 * Per-viewer event filtering for the realtime stream.
 * GM-only payloads are redacted; private messages and voice signalling are
 * dropped for anyone but the recipient.
 */
export function filterEventForViewer(event: RoomEvent, viewer: { userId: string; gm: boolean }): RoomEvent | null {
  const payload = event.payload;
  if (event.type === "voice.signal" && payload.to !== viewer.userId) return null;
  if (event.type === "chat.message" && payload.channel === "direct") {
    if (payload.userId !== viewer.userId && payload.recipientId !== viewer.userId && !viewer.gm) return null;
  }
  if (event.type === "dice.rolled" && payload.mode === "private" && payload.userId !== viewer.userId && !viewer.gm) return null;
  if (payload.gmOnly === true && !viewer.gm) return { ...event, payload: { redacted: true, gmOnly: true } };
  return event;
}
