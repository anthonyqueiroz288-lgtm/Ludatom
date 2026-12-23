import { notFound } from "next/navigation";
import TableRoom from "@/components/table/TableRoom";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function TablePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <TableRoom campaignId={id} viewerId={user.id} />;
}
