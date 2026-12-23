import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { destroyCurrentSession, getSessionUser, requireUser } from "@/lib/auth/session";
import { formatZodError, profileUpdateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getSessionUser();
    return ok({ user });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser();
    const parsed = profileUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const data = parsed.data;

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.displayName !== undefined) patch.displayName = data.displayName;
    if (data.bio !== undefined) patch.bio = data.bio;
    if (data.locale !== undefined) patch.locale = data.locale;
    if (data.theme !== undefined) patch.theme = data.theme;
    if (data.avatarUrl !== undefined) patch.avatarUrl = data.avatarUrl;
    if (data.settings !== undefined) patch.settings = data.settings;

    const [updated] = await db.update(users).set(patch).where(eq(users.id, user.id)).returning();
    return ok({
      user: {
        id: updated.id,
        email: updated.email,
        displayName: updated.displayName,
        handle: updated.handle,
        role: updated.role,
        avatarUrl: updated.avatarUrl,
        locale: updated.locale,
        theme: updated.theme,
        settings: updated.settings,
        emailVerified: Boolean(updated.emailVerifiedAt),
        twoFactorEnabled: updated.twoFactorEnabled,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE() {
  try {
    await destroyCurrentSession();
    return ok({ loggedOut: true });
  } catch (error) {
    return handleApiError(error);
  }
}
