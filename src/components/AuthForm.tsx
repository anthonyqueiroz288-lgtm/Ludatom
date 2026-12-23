"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Mode = "entrar" | "criar-conta" | "recuperar-senha" | "redefinir-senha" | "verificar-email";

interface AuthFormProps {
  mode: Mode;
  token?: string;
  providers: { google: boolean; discord: boolean; mailDelivery: boolean };
  oauthError?: string;
}

export default function AuthForm({ mode, token, providers, oauthError }: AuthFormProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(oauthError ? `Login social indisponível: ${oauthError}` : null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionUrl, setActionUrl] = useState<string | null>(null);
  const [requires2fa, setRequires2fa] = useState(false);

  useEffect(() => {
    if (mode !== "verificar-email" || !token) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        const response = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = (await response.json()) as { error?: string };
        if (cancelled) return;
        if (response.ok) setNotice("E-mail confirmado! Sua conta está verificada.");
        else setError(data.error ?? "Não foi possível confirmar o e-mail.");
      } catch {
        if (!cancelled) setError("Falha de conexão.");
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, token]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setActionUrl(null);
    const form = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) payload[key] = String(value);

    const endpointMap: Record<Mode, string> = {
      entrar: "/api/auth/login",
      "criar-conta": "/api/auth/register",
      "recuperar-senha": "/api/auth/forgot",
      "redefinir-senha": "/api/auth/reset",
      "verificar-email": "/api/auth/resend-verification",
    };

    try {
      const response = await fetch(endpointMap[mode], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        error?: string;
        notice?: string;
        requires2fa?: boolean;
        verifyUrl?: string;
        resetUrl?: string;
        emailDelivered?: boolean;
      };
      if (!response.ok) {
        if (data.requires2fa) setRequires2fa(true);
        setError(data.error ?? "Não foi possível concluir a operação.");
        return;
      }
      if (mode === "entrar" || mode === "criar-conta") {
        if (data.verifyUrl) {
          setNotice(`${data.notice ?? "Confirme seu e-mail."}`);
          setActionUrl(data.verifyUrl);
          setTimeout(() => router.push("/app"), 1200);
        } else {
          router.push("/app");
          router.refresh();
        }
        return;
      }
      if (mode === "recuperar-senha") {
        setNotice(data.notice ?? "Solicitação registrada.");
        if (data.resetUrl) setActionUrl(data.resetUrl);
        return;
      }
      if (mode === "redefinir-senha") {
        setNotice("Senha alterada. Entre com a nova senha.");
        setTimeout(() => router.push("/auth/entrar"), 1200);
        return;
      }
      if (mode === "verificar-email") {
        setNotice(data.verifyUrl ? "E-mail de verificação reenviado. Envio de e-mail não configurado: use o link abaixo." : "Verificação processada.");
        if (data.verifyUrl) setActionUrl(data.verifyUrl);
      }
    } catch {
      setError("Falha de conexão com o servidor.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="conteudo" className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-6 flex items-center justify-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-leather)] text-lg text-[color:var(--color-gold-soft)]">⚔</span>
          <span className="font-display text-2xl tracking-wide">LUDATOM</span>
        </Link>

        <div className="panel p-6">
          <h1 className="font-display text-2xl">
            {mode === "entrar" && "Entrar na sua mesa"}
            {mode === "criar-conta" && "Criar conta gratuita"}
            {mode === "recuperar-senha" && "Recuperar senha"}
            {mode === "redefinir-senha" && "Definir nova senha"}
            {mode === "verificar-email" && "Verificação de e-mail"}
          </h1>
          <p className="mt-1 text-sm text-[color:var(--color-ink-soft)]">
            {mode === "criar-conta"
              ? "Sem assinaturas, sem cartão. O primeiro usuário de uma instância nova se torna superadministrador."
              : mode === "verificar-email"
                ? "Reenvie o link de confirmação para o seu e-mail."
                : "Use seu e-mail e senha."}
          </p>

          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-[color:var(--color-blood)] bg-[color:var(--color-blood)]/10 px-3 py-2 text-sm">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="mt-4 rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-3 py-2 text-sm">
              {notice}
            </p>
          )}
          {actionUrl && (
            <a className="btn mt-2 w-full" href={actionUrl}>
              Abrir link de ação
            </a>
          )}

          {mode !== "verificar-email" && (
            <form className="mt-5 space-y-4" onSubmit={submit}>
              {(mode === "entrar" || mode === "criar-conta" || mode === "recuperar-senha") && (
                <div>
                  <label className="label" htmlFor="email">
                    E-mail
                  </label>
                  <input className="input" id="email" name="email" type="email" required autoComplete="email" />
                </div>
              )}
              {mode === "criar-conta" && (
                <div>
                  <label className="label" htmlFor="displayName">
                    Nome de exibição
                  </label>
                  <input className="input" id="displayName" name="displayName" type="text" required minLength={2} maxLength={60} />
                </div>
              )}
              {(mode === "entrar" || mode === "criar-conta" || mode === "redefinir-senha") && (
                <div>
                  <label className="label" htmlFor="password">
                    Senha
                  </label>
                  <input
                    className="input"
                    id="password"
                    name="password"
                    type="password"
                    required
                    minLength={8}
                    autoComplete={mode === "entrar" ? "current-password" : "new-password"}
                  />
                  {mode !== "entrar" && <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Mínimo de 8 caracteres.</p>}
                </div>
              )}
              {mode === "entrar" && requires2fa && (
                <div>
                  <label className="label" htmlFor="totp">
                    Código do autenticador (2FA)
                  </label>
                  <input className="input" id="totp" name="totp" inputMode="numeric" pattern="[0-9]*" maxLength={6} required />
                </div>
              )}
              {mode === "redefinir-senha" && <input type="hidden" name="token" value={token ?? ""} />}
              <button className="btn btn-primary w-full py-2.5" disabled={busy || (mode === "redefinir-senha" && !token)}>
                {busy ? "Processando…" : mode === "entrar" ? "Entrar" : mode === "criar-conta" ? "Criar conta" : mode === "recuperar-senha" ? "Enviar instruções" : "Salvar senha"}
              </button>
            </form>
          )}

          {mode === "verificar-email" && (
            <form className="mt-5 space-y-3" onSubmit={submit}>
              <button className="btn btn-primary w-full py-2.5" disabled={busy}>
                {busy ? "Processando…" : "Reenviar link de verificação"}
              </button>
            </form>
          )}

          {mode === "entrar" && (
            <div className="mt-6 space-y-3">
              <div className="ornament" />
              <p className="text-center text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">ou entre com</p>
              <div className="grid grid-cols-2 gap-2">
                <a
                  className={`btn ${providers.google ? "" : "pointer-events-none opacity-50"}`}
                  href="/api/auth/oauth/google"
                  aria-disabled={!providers.google}
                  title={providers.google ? "Entrar com Google" : "Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET"}
                >
                  Google
                </a>
                <a
                  className={`btn ${providers.discord ? "" : "pointer-events-none opacity-50"}`}
                  href="/api/auth/oauth/discord"
                  aria-disabled={!providers.discord}
                  title={providers.discord ? "Entrar com Discord" : "Configure DISCORD_CLIENT_ID e DISCORD_CLIENT_SECRET"}
                >
                  Discord
                </a>
              </div>
              <p className="text-center text-xs text-[color:var(--color-ink-soft)]">
                {providers.google || providers.discord
                  ? "Provedores habilitados neste servidor."
                  : "Login social exige credenciais OAuth configuradas no servidor."}
              </p>
            </div>
          )}

          <div className="mt-6 space-y-1 text-center text-sm">
            {mode !== "entrar" && (
              <p>
                <Link className="underline" href="/auth/entrar">
                  Já tenho conta
                </Link>
              </p>
            )}
            {mode !== "criar-conta" && (
              <p>
                <Link className="underline" href="/auth/criar-conta">
                  Criar uma conta gratuita
                </Link>
              </p>
            )}
            {mode === "entrar" && (
              <p>
                <Link className="underline" href="/auth/recuperar-senha">
                  Esqueci minha senha
                </Link>
              </p>
            )}
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-[color:var(--color-ink-soft)]">
          E-mails de verificação/recuperação são enviados apenas se o servidor tiver um provedor configurado.
        </p>
      </div>
    </main>
  );
}
