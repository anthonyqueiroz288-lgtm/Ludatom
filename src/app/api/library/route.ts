import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assetFavorites, assets } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { assetPublishSchema, formatZodError } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public resource library with search, filters, facets and the caller's favourites. */
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
    const kind = url.searchParams.get("kind") ?? "";
    const category = url.searchParams.get("category") ?? "";
    const mine = url.searchParams.get("mine") === "1";
    const favoritesOnly = url.searchParams.get("favorites") === "1";
    const sort = url.searchParams.get("sort") ?? "recent";

    const conditions = [];
    if (mine) conditions.push(eq(assets.ownerId, user.id));
    else conditions.push(or(eq(assets.isPublic, true), eq(assets.ownerId, user.id)));
    if (kind) conditions.push(eq(assets.kind, kind as "map"));
    if (category) conditions.push(eq(assets.category, category));
    if (q) conditions.push(or(ilike(assets.name, `%${q}%`), ilike(assets.description, `%${q}%`)));

    if (favoritesOnly) {
      const favRows = await db.select({ assetId: assetFavorites.assetId }).from(assetFavorites).where(eq(assetFavorites.userId, user.id));
      const ids = favRows.map((row) => row.assetId);
      if (ids.length === 0) return ok({ assets: [], facets: { kinds: [], categories: [] } });
      conditions.push(inArray(assets.id, ids));
    }

    const orderBy =
      sort === "rating"
        ? sql`case when ${assets.ratingCount} = 0 then 0 else ${assets.ratingSum}::float / ${assets.ratingCount} end desc`
        : sort === "favorites"
          ? desc(assets.favourites)
          : desc(assets.createdAt);

    const rows = await db
      .select()
      .from(assets)
      .where(and(...conditions))
      .orderBy(orderBy)
      .limit(120);

    const favourites = await db.select({ assetId: assetFavorites.assetId }).from(assetFavorites).where(eq(assetFavorites.userId, user.id));
    const favouriteSet = new Set(favourites.map((row) => row.assetId));

    const kindFacets = await db
      .select({ kind: assets.kind, value: sql<number>`count(*)` })
      .from(assets)
      .where(or(eq(assets.isPublic, true), eq(assets.ownerId, user.id)))
      .groupBy(assets.kind);
    const categoryFacets = await db
      .select({ category: assets.category, value: sql<number>`count(*)` })
      .from(assets)
      .where(or(eq(assets.isPublic, true), eq(assets.ownerId, user.id)))
      .groupBy(assets.category);

    return ok({
      assets: rows.map((asset) => ({
        id: asset.id,
        kind: asset.kind,
        name: asset.name,
        description: asset.description,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        category: asset.category,
        tags: asset.tags,
        license: asset.license,
        authorName: asset.authorName,
        source: asset.source,
        isPublic: asset.isPublic,
        favourites: asset.favourites,
        rating: asset.ratingCount > 0 ? Number((asset.ratingSum / asset.ratingCount).toFixed(2)) : null,
        ratingCount: asset.ratingCount,
        isMine: asset.ownerId === user.id,
        isFavourite: favouriteSet.has(asset.id),
        createdAt: asset.createdAt.toISOString(),
      })),
      facets: {
        kinds: kindFacets.map((row) => ({ kind: row.kind, count: Number(row.value) })),
        categories: categoryFacets.map((row) => ({ category: row.category, count: Number(row.value) })),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`publish:${user.id}`, 30, 60 * 60_000);
    if (!limit.ok) return fail(429, `Limite de publicações atingido. Aguarde ${limit.retryAfterSeconds}s.`);

    const parsed = assetPublishSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;
    if (!/^(https?:\/\/|\/api\/uploads\/)/.test(input.url)) return fail(400, "URL inválida. Envie um arquivo ou use uma URL http(s).");

    const [asset] = await db
      .insert(assets)
      .values({
        ownerId: user.id,
        kind: input.kind,
        name: input.name,
        description: input.description ?? "",
        url: input.url,
        thumbnailUrl: input.thumbnailUrl ?? null,
        category: input.category ?? "generic",
        tags: input.tags ?? [],
        license: input.license ?? "CC-BY-4.0",
        authorName: user.displayName,
        source: "published",
        isPublic: input.isPublic ?? true,
      })
      .returning();

    await logAudit({ actorId: user.id, action: "asset.publish", targetType: "asset", targetId: asset.id, metadata: { kind: asset.kind } });
    return ok({ asset: { id: asset.id, name: asset.name, url: asset.url } }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
