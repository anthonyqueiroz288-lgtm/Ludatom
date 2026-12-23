import { fail, handleApiError } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { getCampaignAccess } from "@/lib/campaigns";
import { buildCampaignBundle } from "@/lib/campaignBundle";
import { isGm } from "@/lib/permissions";
import { slugify } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const access = await getCampaignAccess(id, user, { requireMember: true });
    if (!isGm(access.actor)) return fail(403, "Somente o mestre pode exportar a campanha.");
    const bundle = await buildCampaignBundle(access.campaign);
    await logAudit({ actorId: user.id, action: "campaign.export", targetType: "campaign", targetId: id });
    const filename = `ludatom-${slugify(access.campaign.name) || "campanha"}-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify(bundle, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
