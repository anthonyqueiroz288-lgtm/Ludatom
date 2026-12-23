import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { assetComments, assetFavorites, assetRatings, assets, reports } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { formatZodError, reportSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const interactSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("favorite") }),
  z.object({ type: z.literal("rate"), rating: z.number().int().min(1).max(5) }),
  z.object({ type: z.literal("comment"), body: z.string().trim().min(1).max(1000) }),
  z.object({ type: z.literal("report"), reason: z.string().trim().min(3).max(200), details: z.string().max(1000).optional() }),
]);

async function loadAsset(id: string) {
  const [asset] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
  return asset ?? null;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const asset = await loadAsset(id);
    if (!asset) return fail(404, "Recurso não encontrado.");
    if (!asset.isPublic && asset.ownerId !== user.id) return fail(403, "Recurso privado.");

    const comments = await db
      .select({ id: assetComments.id, body: assetComments.body, createdAt: assetComments.createdAt, userId: assetComments.userId })
      .from(assetComments)
      .where(eq(assetComments.assetId, id))
      .orderBy(desc(assetComments.createdAt))
      .limit(50);
    const [favorite] = await db
      .select()
      .from(assetFavorites)
      .where(and(eq(assetFavorites.assetId, id), eq(assetFavorites.userId, user.id)))
      .limit(1);
    const [myRating] = await db
      .select()
      .from(assetRatings)
      .where(and(eq(assetRatings.assetId, id), eq(assetRatings.userId, user.id)))
      .limit(1);

    return ok({
      asset: {
        ...asset,
        rating: asset.ratingCount > 0 ? Number((asset.ratingSum / asset.ratingCount).toFixed(2)) : null,
        isFavourite: Boolean(favorite),
        myRating: myRating?.rating ?? null,
        isMine: asset.ownerId === user.id,
      },
      comments: comments.map((comment) => ({ ...comment, createdAt: comment.createdAt.toISOString() })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const limit = rateLimit(`interact:${user.id}`, 120, 60_000);
    if (!limit.ok) return fail(429, `Muitas interações. Aguarde ${limit.retryAfterSeconds}s.`);

    const asset = await loadAsset(id);
    if (!asset) return fail(404, "Recurso não encontrado.");
    if (!asset.isPublic && asset.ownerId !== user.id) return fail(403, "Recurso privado.");

    const parsed = interactSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;

    if (input.type === "favorite") {
      const [existing] = await db
        .select()
        .from(assetFavorites)
        .where(and(eq(assetFavorites.assetId, id), eq(assetFavorites.userId, user.id)))
        .limit(1);
      if (existing) {
        await db.delete(assetFavorites).where(and(eq(assetFavorites.assetId, id), eq(assetFavorites.userId, user.id)));
        await db.update(assets).set({ favourites: sql`greatest(${assets.favourites} - 1, 0)` }).where(eq(assets.id, id));
      } else {
        await db.insert(assetFavorites).values({ assetId: id, userId: user.id });
        await db.update(assets).set({ favourites: sql`${assets.favourites} + 1` }).where(eq(assets.id, id));
      }
      const [updated] = await db.select({ favourites: assets.favourites }).from(assets).where(eq(assets.id, id)).limit(1);
      return ok({ favourited: !existing, favourites: updated?.favourites ?? 0 });
    }

    if (input.type === "rate") {
      const [existing] = await db
        .select()
        .from(assetRatings)
        .where(and(eq(assetRatings.assetId, id), eq(assetRatings.userId, user.id)))
        .limit(1);
      if (existing) {
        await db.update(assetRatings).set({ rating: input.rating }).where(eq(assetRatings.userId, user.id));
      } else {
        await db.insert(assetRatings).values({ assetId: id, userId: user.id, rating: input.rating });
      }
      const [agg] = await db
        .select({ sum: sql<number>`coalesce(sum(${assetRatings.rating}), 0)`, count: sql<number>`count(*)` })
        .from(assetRatings)
        .where(eq(assetRatings.assetId, id));
      await db
        .update(assets)
        .set({ ratingSum: Number(agg.sum), ratingCount: Number(agg.count) })
        .where(eq(assets.id, id));
      return ok({ rating: input.rating, average: Number(agg.count) > 0 ? Number((Number(agg.sum) / Number(agg.count)).toFixed(2)) : null });
    }

    if (input.type === "comment") {
      const [comment] = await db
        .insert(assetComments)
        .values({ assetId: id, userId: user.id, body: input.body })
        .returning();
      return ok({ comment: { id: comment.id, body: comment.body, createdAt: comment.createdAt.toISOString(), userId: user.id } }, 201);
    }

    const report = reportSchema.safeParse({ targetType: "asset", targetId: id, reason: input.reason, details: input.details });
    if (!report.success) return fail(400, formatZodError(report.error));
    await db.insert(reports).values({
      reporterId: user.id,
      targetType: "asset",
      targetId: id,
      reason: report.data.reason,
      details: report.data.details ?? "",
    });
    await logAudit({ actorId: user.id, action: "report.create", targetType: "asset", targetId: id, metadata: { reason: input.reason } });
    return ok({ reported: true }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
