import LibraryBrowser from "@/components/LibraryBrowser";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  await requireUser();
  return <LibraryBrowser />;
}
