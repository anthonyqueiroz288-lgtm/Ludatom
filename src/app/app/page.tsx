import Dashboard from "@/components/Dashboard";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AppHomePage() {
  const user = await requireUser();
  return <Dashboard userName={user.displayName} />;
}
