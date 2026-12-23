/**
 * Realtime transport.
 *
 * Design: every state change is appended to `room_events` (durable, ordered by
 * bigserial id) and announced in-process to SSE subscribers. Clients reconnect
 * with their last cursor and replay the gap, so a dropped connection never
 * loses state. Swapping the transport (e.g. a WebSocket gateway) only requires
 * re-implementing this module.
 */
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { roomEvents } from "@/db/schema";
import type { RoomEvent } from "@/lib/types";

type Listener = () => void;

const globalForBus = globalThis as typeof globalThis & { __ludatomBus?: Map<string, Set<Listener>> };
const bus: Map<string, Set<Listener>> = globalForBus.__ludatomBus ?? new Map();
globalForBus.__ludatomBus = bus;

export function subscribeToRoom(campaignId: string, listener: Listener): () => void {
  const set = bus.get(campaignId) ?? new Set<Listener>();
  set.add(listener);
  bus.set(campaignId, set);
  return () => {
    const current = bus.get(campaignId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) bus.delete(campaignId);
  };
}

export function notifyRoom(campaignId: string): void {
  const set = bus.get(campaignId);
  if (!set) return;
  for (const listener of set) {
    try {
      listener();
    } catch {
      // A broken subscriber must never break the publisher.
    }
  }
}

/** Resolves when the room has activity or after `timeoutMs` (SSE heartbeat). */
export function waitForRoomActivity(campaignId: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve();
    }, timeoutMs);
    const unsubscribe = subscribeToRoom(campaignId, () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      resolve();
    });
  });
}

export interface PublishInput {
  campaignId: string;
  type: string;
  payload?: Record<string, unknown>;
  actorId?: string | null;
}

export async function publishEvent({ campaignId, type, payload = {}, actorId = null }: PublishInput): Promise<RoomEvent> {
  const [row] = await db
    .insert(roomEvents)
    .values({ campaignId, type, payload, actorId })
    .returning();
  notifyRoom(campaignId);
  return toRoomEvent(row);
}

export function toRoomEvent(row: typeof roomEvents.$inferSelect): RoomEvent {
  return {
    id: row.id,
    campaignId: row.campaignId,
    type: row.type,
    payload: row.payload ?? {},
    actorId: row.actorId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function eventsSince(campaignId: string, cursor: number, limit = 250): Promise<RoomEvent[]> {
  const rows = await db
    .select()
    .from(roomEvents)
    .where(and(eq(roomEvents.campaignId, campaignId), gt(roomEvents.id, cursor)))
    .orderBy(asc(roomEvents.id))
    .limit(limit);
  return rows.map(toRoomEvent);
}

export async function latestCursor(campaignId: string): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`coalesce(max(${roomEvents.id}), 0)` })
    .from(roomEvents)
    .where(eq(roomEvents.campaignId, campaignId));
  return Number(row?.value ?? 0);
}

/** Housekeeping: keep the durable log bounded (reconnect window). */
export async function pruneOldEvents(campaignId: string, keep = 4000): Promise<void> {
  await db.execute(sql`
    delete from room_events
    where campaign_id = ${campaignId}
      and id <= (
        select coalesce(max(id), 0) - ${keep} from room_events where campaign_id = ${campaignId}
      )
  `);
}
