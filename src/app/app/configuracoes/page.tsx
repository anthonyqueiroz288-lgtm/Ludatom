import SettingsPanel from "@/components/SettingsPanel";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireUser();
  return <SettingsPanel />;
}
