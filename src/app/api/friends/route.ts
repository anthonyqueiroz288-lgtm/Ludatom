import { and, eq, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { relationships, users } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await db
      .select({ relationship: relationships })
      .from(relationships)
      .where(or(eq(relationships.requesterId, user.id), eq(relationships.addresseeId, user.id)));

    const otherIds = Array.from(new Set(rows.flatMap(({ relationship }) => [relationship.requesterId, relationship.addresseeId]))).filter(
      (id) => id !== user.id,
    );
    const people = otherIds.length
      ? await db.select({ id: users.id, displayName: users.displayName, handle: users.handle, avatarUrl: users.avatarUrl }).from(users)
      : [];
    const peopleMap = new Map(people.map((person) => [person.id, person]));

    const friends = [];
    const incoming = [];
    const outgoing = [];
    const blocked = [];

    for (const { relationship } of rows) {
      const otherId = relationship.requesterId === user.id ? relationship.addresseeId : relationship.requesterId;
      const person = peopleMap.get(otherId);
      if (!person) continue;
      const base = {
        id: relationship.id,
        userId: person.id,
        displayName: person.displayName,
        handle: person.handle,
        avatarUrl: person.avatarUrl,
        status: relationship.status,
      };
      if (relationship.status === "accepted") friends.push(base);
      else if (relationship.status === "blocked") blocked.push(base);
      else if (relationship.addresseeId === user.id) incoming.push(base);
      else outgoing.push(base);
    }

    return ok({ friends, incoming, outgoing, blocked });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`friends:${user.id}`, 40, 10 * 60_000);
    if (!limit.ok) return fail(429, `Muitas ações. Aguarde ${limit.retryAfterSeconds}s.`);
    const body = (await readJson(request)) as { action?: string; handle?: string; id?: string; userId?: string };
    const action = body.action ?? "";

    if (action === "request") {
      const handle = (body.handle ?? "").trim().toLowerCase().replace(/^@/, "");
      if (!handle) return fail(400, "Informe o usuário (@handle).");
      const [target] = await db.select().from(users).where(eq(users.handle, handle)).limit(1);
      if (!target) return fail(404, "Usuário não encontrado.");
      if (target.id === user.id) return fail(400, "Você não pode adicionar a si mesmo.");
      const [existing] = await db
        .select()
        .from(relationships)
        .where(
          or(
            and(eq(relationships.requesterId, user.id), eq(relationships.addresseeId, target.id)),
            and(eq(relationships.requesterId, target.id), eq(relationships.addresseeId, user.id)),
          ),
        )
        .limit(1);
      if (existing) {
        if (existing.status === "pending" && existing.addresseeId === user.id) {
          await db.update(relationships).set({ status: "accepted", updatedAt: new Date() }).where(eq(relationships.id, existing.id));
          return ok({ accepted: true, id: existing.id });
        }
        return fail(409, "Já existe uma relação com este usuário.");
      }
      const [created] = await db.insert(relationships).values({ requesterId: user.id, addresseeId: target.id, status: "pending" }).returning();
      return ok({ requested: true, id: created.id }, 201);
    }

    if (action === "accept" || action === "decline" || action === "remove" || action === "unblock") {
      const id = body.id ?? "";
      const [relationship] = await db.select().from(relationships).where(eq(relationships.id, id)).limit(1);
      if (!relationship) return fail(404, "Relação não encontrada.");
      if (relationship.requesterId !== user.id && relationship.addresseeId !== user.id) return fail(403, "Sem permissão.");
      if (action === "accept") {
        if (relationship.addresseeId !== user.id) return fail(403, "Somente quem recebeu o pedido pode aceitar.");
        await db.update(relationships).set({ status: "accepted", updatedAt: new Date() }).where(eq(relationships.id, id));
        await logAudit({ actorId: user.id, action: "friend.accept", targetType: "user", targetId: relationship.requesterId });
        return ok({ accepted: true });
      }
      await db.delete(relationships).where(eq(relationships.id, id));
      return ok({ removed: true });
    }

    if (action === "block") {
      const targetId = body.userId ?? "";
      if (targetId === user.id) return fail(400, "Você não pode bloquear a si mesmo.");
      const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!target) return fail(404, "Usuário não encontrado.");
      const [existing] = await db
        .select()
        .from(relationships)
        .where(or(and(eq(relationships.requesterId, user.id), eq(relationships.addresseeId, targetId)), and(eq(relationships.requesterId, targetId), eq(relationships.addresseeId, user.id))))
        .limit(1);
      if (existing) {
        await db.update(relationships).set({ status: "blocked", updatedAt: new Date() }).where(eq(relationships.id, existing.id));
      } else {
        await db.insert(relationships).values({ requesterId: user.id, addresseeId: targetId, status: "blocked" });
      }
      await logAudit({ actorId: user.id, action: "user.block", targetType: "user", targetId });
      return ok({ blocked: true });
    }

    return fail(400, "Ação inválida.");
  } catch (error) {
    return handleApiError(error);
  }
}

void ne;
