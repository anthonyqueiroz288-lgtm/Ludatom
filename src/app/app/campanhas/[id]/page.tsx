import { notFound } from "next/navigation";
import CampaignPrep from "@/components/CampaignPrep";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function CampaignPrepPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <CampaignPrep campaignId={id} viewerId={user.id} />;
}
