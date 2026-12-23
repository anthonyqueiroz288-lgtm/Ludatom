import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { maps } from "@/db/schema";
import { handleApiError, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public/template maps available to import into a campaign. */
export async function GET() {
  try {
    await requireUser();
    const rows = await db
      .select()
      .from(maps)
      .where(and(eq(maps.isTemplate, true), or(eq(maps.isPublic, true), isNull(maps.ownerId))))
      .orderBy(desc(maps.createdAt))
      .limit(80);
    return ok({
      maps: rows.map((map) => ({
        id: map.id,
        name: map.name,
        description: map.description,
        width: map.width,
        height: map.height,
        category: map.category,
        tags: map.tags,
        license: map.license,
        authorName: map.authorName,
        gridType: map.settings.gridType,
        backgroundUrl: map.settings.backgroundUrl ?? null,
        wallCount: map.shapes.filter((shape) => shape.kind === "wall" || shape.kind === "door" || shape.kind === "secretDoor").length,
        lightCount: map.shapes.filter((shape) => shape.kind === "light").length,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
