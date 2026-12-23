import { fail, handleApiError, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCampaignAccess } from "@/lib/campaigns";
import { buildTableState } from "@/lib/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const access = await getCampaignAccess(id, user, { allowPublic: true });
    if (!access.isMember) return fail(403, "Entre na campanha para ver a mesa.");
    const state = await buildTableState(access, user);
    return ok(state);
  } catch (error) {
    return handleApiError(error);
  }
}
