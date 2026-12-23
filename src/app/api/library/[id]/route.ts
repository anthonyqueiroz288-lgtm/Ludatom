import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { assets } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { formatZodError } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().trim().min(2).max(90).optional(),
  description: z.string().max(1500).optional(),
  category: z.string().max(40).optional(),
  tags: z.array(z.string().max(30)).max(20).optional(),
  license: z.string().max(60).optional(),
  isPublic: z.boolean().optional(),
  thumbnailUrl: z.string().max(500).nullable().optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const [asset] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
    if (!asset) return fail(404, "Recurso não encontrado.");
    if (asset.ownerId !== user.id && user.role !== "superadmin" && user.role !== "admin") return fail(403, "Sem permissão.");
    const parsed = patchSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;
    const [updated] = await db
      .update(assets)
      .set({
        name: input.name ?? asset.name,
        description: input.description ?? asset.description,
        category: input.category ?? asset.category,
        tags: input.tags ?? asset.tags,
        license: input.license ?? asset.license,
        isPublic: input.isPublic ?? asset.isPublic,
        thumbnailUrl: input.thumbnailUrl === undefined ? asset.thumbnailUrl : input.thumbnailUrl,
        updatedAt: new Date(),
      })
      .where(eq(assets.id, id))
      .returning();
    await logAudit({ actorId: user.id, action: "asset.update", targetType: "asset", targetId: id });
    return ok({ asset: { id: updated.id, name: updated.name, isPublic: updated.isPublic } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const [asset] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
    if (!asset) return fail(404, "Recurso não encontrado.");
    const isStaff = user.role === "admin" || user.role === "superadmin" || user.role === "moderator";
    if (asset.ownerId !== user.id && !isStaff) return fail(403, "Sem permissão.");
    await db.delete(assets).where(eq(assets.id, id));
    await logAudit({ actorId: user.id, action: "asset.delete", targetType: "asset", targetId: id, metadata: { byStaff: isStaff } });
    return ok({ deleted: id });
  } catch (error) {
    return handleApiError(error);
  }
}
