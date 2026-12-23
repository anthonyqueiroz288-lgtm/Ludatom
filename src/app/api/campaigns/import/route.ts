import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { importCampaignBundle } from "@/lib/campaignBundle";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`import:${user.id}`, 10, 60 * 60_000);
    if (!limit.ok) return fail(429, `Limite de importações atingido. Aguarde ${limit.retryAfterSeconds}s.`);
    const payload = await readJson(request);
    const result = await importCampaignBundle(payload, user.id);
    await logAudit({ actorId: user.id, action: "campaign.import", targetType: "campaign", targetId: result.campaignId, metadata: result.counts });
    return ok(result, 201);
  } catch (error) {
    if (error instanceof Error && !("status" in error)) return fail(400, error.message);
    return handleApiError(error);
  }
}
