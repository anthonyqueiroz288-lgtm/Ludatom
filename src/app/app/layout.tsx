import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";
import { getSessionUser } from "@/lib/auth/session";
import { ensureSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/auth/entrar");
  try {
    await ensureSeeded();
  } catch (error) {
    console.error("[ludatom] seed failed", error);
  }
  return (
    <AppShell
      user={{ id: user.id, displayName: user.displayName, handle: user.handle, role: user.role, avatarUrl: user.avatarUrl, theme: user.theme }}
    >
      {children}
    </AppShell>
  );
}
