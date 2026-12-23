import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getSessionUser } from "@/lib/auth/session";

const MODES = ["entrar", "criar-conta", "recuperar-senha", "redefinir-senha", "verificar-email"] as const;
type Mode = (typeof MODES)[number];

export const dynamic = "force-dynamic";

export default async function AuthPage({
  params,
  searchParams,
}: {
  params: Promise<{ mode: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { mode } = await params;
  if (!MODES.includes(mode as Mode)) redirect("/auth/entrar");
  const query = await searchParams;
  const user = await getSessionUser();
  if (user) redirect("/app");
  const token = typeof query.token === "string" ? query.token : undefined;
  const oauthError = typeof query.oauth === "string" ? query.oauth : undefined;
  const providers = {
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    discord: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
    mailDelivery: Boolean(process.env.RESEND_API_KEY && process.env.LUDATOM_MAIL_FROM),
  };
  return <AuthForm mode={mode as Mode} token={token} providers={providers} oauthError={oauthError} />;
}
