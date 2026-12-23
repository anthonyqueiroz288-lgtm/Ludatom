"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

const THEMES = [
  { id: "parchment", label: "Pergaminho" },
  { id: "night", label: "Meia-noite" },
  { id: "grimoire", label: "Grimório" },
  { id: "ember", label: "Brasa" },
];

interface AppShellProps {
  user: { id: string; displayName: string; handle: string; role: string; avatarUrl: string | null; theme: string };
  children: ReactNode;
}

export default function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [theme, setTheme] = useState(user.theme || "parchment");
  const [menuOpen, setMenuOpen] = useState(false);
  const isStaff = ["superadmin", "admin", "moderator"].includes(user.role);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  const nav = [
    { href: "/app", label: "Painel", icon: "🏰" },
    { href: "/app/biblioteca", label: "Biblioteca", icon: "📚" },
    { href: "/app/configuracoes", label: "Configurações", icon: "⚙️" },
    ...(isStaff ? [{ href: "/app/admin", label: "Administração", icon: "🛡️" }] : []),
  ];

  async function applyTheme(next: string) {
    setTheme(next);
    document.documentElement.classList.remove("theme-night", "theme-grimoire", "theme-ember");
    if (next !== "parchment") document.documentElement.classList.add(`theme-${next}`);
    document.cookie = `ludatom_theme=${next}; path=/; max-age=${60 * 60 * 24 * 365}`;
    try {
      await fetch("/api/auth/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: next }),
      });
    } catch {
      // Theme still applies locally.
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="border-b border-[color:var(--color-border)] bg-[color:var(--color-leather)] text-[color:var(--color-parchment)] lg:min-h-screen lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link href="/app" className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-night)] text-[color:var(--color-gold-soft)]">⚔</span>
            <span className="font-display text-lg tracking-wide">LUDATOM</span>
          </Link>
          <button className="btn btn-ghost px-2 text-[color:var(--color-parchment)] lg:hidden" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen}>
            ☰
          </button>
        </div>
        <nav className={`${menuOpen ? "block" : "hidden"} px-2 pb-3 lg:block`} aria-label="Navegação principal">
          {nav.map((item) => {
            const active = pathname === item.href || (item.href !== "/app" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`mb-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? "bg-[color:var(--color-gold)] text-[#221a08]" : "text-[color:var(--color-parchment)] hover:bg-white/10"
                }`}
              >
                <span aria-hidden>{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
          <div className="mt-4 rounded-lg border border-white/15 p-3 text-xs">
            <p className="font-medium text-[color:var(--color-parchment)]">{user.displayName}</p>
            <p className="text-[color:var(--color-gold-soft)]">@{user.handle}</p>
            <label className="mt-3 block text-[10px] uppercase tracking-widest text-[color:var(--color-gold-soft)]" htmlFor="theme-select">
              Tema
            </label>
            <select
              id="theme-select"
              className="mt-1 w-full rounded border border-white/20 bg-transparent px-2 py-1 text-xs text-[color:var(--color-parchment)]"
              value={theme}
              onChange={(event) => applyTheme(event.target.value)}
            >
              {THEMES.map((option) => (
                <option key={option.id} value={option.id} className="text-black">
                  {option.label}
                </option>
              ))}
            </select>
            <button className="btn btn-ghost mt-3 w-full text-[color:var(--color-parchment)] hover:bg-white/10" onClick={logout}>
              Sair
            </button>
          </div>
        </nav>
      </aside>
      <main id="conteudo" className="min-w-0 px-4 py-5 lg:px-8">
        {children}
      </main>
    </div>
  );
}
