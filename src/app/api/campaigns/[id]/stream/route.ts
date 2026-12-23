import { sql } from "drizzle-orm";
import { db } from "@/db";
import { presence } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { getCampaignAccess } from "@/lib/campaigns";
import { eventsSince, latestCursor, waitForRoomActivity } from "@/lib/realtime";
import { filterEventForViewer } from "@/lib/streamFilter";
import { isGm } from "@/lib/permissions";
import { randomToken } from "@/lib/server/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await requireUser();
  const access = await getCampaignAccess(id, user, { requireMember: true });
  if (!access.isMember) return new Response(JSON.stringify({ error: "Entre na campanha para acompanhar a mesa." }), { status: 403 });

  const viewer = { userId: user.id, gm: isGm(access.actor) };
  const url = new URL(request.url);
  const sinceParam = request.headers.get("last-event-id") ?? url.searchParams.get("cursor");
  const startCursor = sinceParam !== null && sinceParam !== "" ? Math.max(0, Number(sinceParam) || 0) : await latestCursor(id);
  const connectionId = randomToken(8);
  const encoder = new TextEncoder();

  let closed = false;
  const cleanup = async () => {
    if (closed) return;
    closed = true;
    try {
      await db
        .delete(presence)
        .where(sql`${presence.campaignId} = ${id} and ${presence.connectionId} = ${connectionId}`);
    } catch {
      // best effort
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const touchPresence = async (cursor: number) => {
        try {
          await db
            .insert(presence)
            .values({ campaignId: id, userId: user.id, connectionId, status: "online", cursor })
            .onConflictDoUpdate({
              target: [presence.campaignId, presence.userId],
              set: { connectionId, status: "online", cursor, lastSeenAt: new Date() },
            });
        } catch {
          // presence is advisory
        }
      };

      await touchPresence(startCursor);
      send(`retry: 2000\n: connected ${connectionId}\n\n`);

      request.signal.addEventListener("abort", () => {
        void cleanup();
      });

      let cursor = startCursor;
      let heartbeat = 0;
      while (!closed) {
        try {
          const events = await eventsSince(id, cursor, 200);
          if (events.length > 0) {
            for (const event of events) {
              cursor = event.id;
              const filtered = filterEventForViewer(event, viewer);
              if (!filtered) continue;
              send(`id: ${event.id}\nevent: room\ndata: ${JSON.stringify(filtered)}\n\n`);
            }
            await touchPresence(cursor);
            continue;
          }
          heartbeat += 1;
          if (heartbeat % 3 === 0) {
            send(`: ping\n\n`);
            await touchPresence(cursor);
          }
          await waitForRoomActivity(id, 2000);
        } catch (error) {
          console.error("[ludatom] SSE loop error", error);
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }
      try {
        controller.close();
      } catch {
        // already closed
      }
      void cleanup();
    },
    cancel() {
      void cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
