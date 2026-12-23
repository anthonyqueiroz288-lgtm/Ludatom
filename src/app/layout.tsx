import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "LUDATOM — sua mesa, suas regras, seu universo",
  description:
    "Plataforma universal de RPG de mesa: mapas 2D e 3D, tokens, dados, fichas personalizáveis, combate, multiplayer em tempo real. Gratuita, sem assinaturas.",
  applicationName: "LUDATOM",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg", apple: "/icons/icon.svg" },
  openGraph: {
    title: "LUDATOM — Virtual Tabletop universal",
    description: "Sua mesa, suas regras, seu universo. VTT gratuito com mapas, tokens, dados e multiplayer em tempo real.",
    images: ["/images/hero.jpg"],
  },
};

export const viewport: Viewport = {
  themeColor: "#3a2a1c",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  let theme = "parchment";
  let locale = "pt-BR";
  let reduceMotion = false;
  try {
    const store = await cookies();
    theme = store.get("ludatom_theme")?.value ?? "parchment";
    locale = store.get("ludatom_locale")?.value ?? "pt-BR";
    reduceMotion = store.get("ludatom_reduce_motion")?.value === "1";
  } catch {
    theme = "parchment";
  }
  const themeClass = theme === "parchment" ? "" : `theme-${theme}`;
  return (
    <html lang={locale} className={themeClass} data-reduce-motion={reduceMotion ? "1" : "0"}>
      <body className="min-h-screen antialiased">
        <a href="#conteudo" className="skip-link">
          Ir para o conteúdo principal
        </a>
        {children}
      </body>
    </html>
  );
}
