import { redirect } from "next/navigation";
import AdminPanel from "@/components/AdminPanel";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await requireUser();
  if (!["superadmin", "admin", "moderator"].includes(user.role)) redirect("/app");
  return <AdminPanel />;
}
