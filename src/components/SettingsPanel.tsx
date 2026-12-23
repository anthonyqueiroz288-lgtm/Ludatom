"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime, getJson, patchJson, postJson } from "@/lib/client";

interface SessionUserPayload {
  id: string;
  email: string;
  displayName: string;
  handle: string;
  role: string;
  avatarUrl: string | null;
  locale: string;
  theme: string;
  bio?: string;
  twoFactorEnabled?: boolean;
}

interface ObsidianConfig {
  id: string;
  name: string;
  campaignId: string | null;
  folder: string;
  vaultName: string | null;
  tokenPrefix: string;
  lastSyncAt: string | null;
  linkedNotes: number;
  createdAt: string;
}

export default function SettingsPanel() {
  const [user, setUser] = useState<SessionUserPayload | null>(null);
  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [configs, setConfigs] = useState<ObsidianConfig[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [twoFactor, setTwoFactor] = useState<{ secret: string; uri: string } | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [session, campaignData, obsidian] = await Promise.all([
        getJson<{ user: SessionUserPayload | null }>("/api/auth/session"),
        getJson<{ campaigns: Array<{ id: string; name: string }> }>("/api/campaigns"),
        getJson<{ configs: ObsidianConfig[] }>("/api/integrations/obsidian"),
      ]);
      setUser(session.user);
      setCampaigns(campaignData.campaigns);
      setConfigs(obsidian.configs);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar configurações.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function updateProfile(form: FormData) {
    setBusy(true);
    setError(null);
    try {
      await patchJson("/api/auth/session", {
        displayName: String(form.get("displayName") ?? ""),
        bio: String(form.get("bio") ?? ""),
        locale: String(form.get("locale") ?? "pt-BR"),
        theme: String(form.get("theme") ?? "parchment"),
        avatarUrl: String(form.get("avatarUrl") ?? ""),
      });
      const theme = String(form.get("theme") ?? "parchment");
      document.cookie = `ludatom_theme=${theme}; path=/; max-age=${60 * 60 * 24 * 365}`;
      document.cookie = `ludatom_locale=${String(form.get("locale") ?? "pt-BR")}; path=/; max-age=${60 * 60 * 24 * 365}`;
      setNotice("Perfil atualizado. Recarregando a interface para aplicar tema e idioma…");
      await load();
      setTimeout(() => window.location.reload(), 900);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Falha ao salvar perfil.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-3xl">Configurações</h1>
        <p className="text-sm text-[color:var(--color-ink-soft)]">Perfil, aparência, segurança, integrações e acessibilidade.</p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-[color:var(--color-blood)] bg-[color:var(--color-blood)]/10 px-4 py-2 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-4 py-2 text-sm">{notice}</p>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-5">
          <h2 className="panel-title">Perfil e aparência</h2>
          {user ? (
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void updateProfile(new FormData(event.currentTarget));
              }}
            >
              <div>
                <label className="label" htmlFor="displayName">Nome de exibição</label>
                <input className="input" id="displayName" name="displayName" defaultValue={user.displayName} required maxLength={60} />
              </div>
              <div>
                <label className="label" htmlFor="bio">Bio</label>
                <textarea className="textarea" id="bio" name="bio" rows={2} defaultValue={user.bio ?? ""} maxLength={600} />
              </div>
              <div>
                <label className="label" htmlFor="avatarUrl">URL do avatar</label>
                <input className="input" id="avatarUrl" name="avatarUrl" defaultValue={user.avatarUrl ?? ""} maxLength={500} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="locale">Idioma</label>
                  <select className="select" id="locale" name="locale" defaultValue={user.locale}>
                    <option value="pt-BR">Português (Brasil)</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="theme">Tema</label>
                  <select className="select" id="theme" name="theme" defaultValue={user.theme}>
                    <option value="parchment">Pergaminho (claro)</option>
                    <option value="night">Meia-noite (escuro)</option>
                    <option value="grimoire">Grimório (arcano)</option>
                    <option value="ember">Brasa (quente)</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  defaultChecked={typeof document !== "undefined" && document.documentElement.dataset.reduceMotion === "1"}
                  onChange={(event) => {
                    document.cookie = `ludatom_reduce_motion=${event.target.checked ? "1" : "0"}; path=/; max-age=${60 * 60 * 24 * 365}`;
                    document.documentElement.dataset.reduceMotion = event.target.checked ? "1" : "0";
                  }}
                />
                Reduzir animações
              </label>
              <button className="btn btn-primary" disabled={busy}>Salvar perfil</button>
              <p className="text-xs text-[color:var(--color-ink-soft)]">
                Conta: {user.email} · @{user.handle} · função global: {user.role}
              </p>
            </form>
          ) : (
            <p className="mt-3 text-sm text-[color:var(--color-ink-soft)]">Carregando…</p>
          )}
        </section>

        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="panel-title">Segurança</h2>
            <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">
              Autenticação em dois fatores (TOTP) e sessões. O código funciona em Google Authenticator, Authy, 1Password e afins.
            </p>
            {user?.twoFactorEnabled ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  setBusy(true);
                  try {
                    await postJson("/api/auth/2fa-disable", { password: String(form.get("password") ?? "") });
                    setNotice("2FA desativado.");
                    await load();
                  } catch (disableError) {
                    setError(disableError instanceof Error ? disableError.message : "Falha ao desativar 2FA.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <p className="text-sm">2FA está ativo nesta conta.</p>
                <input className="input" name="password" type="password" placeholder="Sua senha" required autoComplete="current-password" />
                <button className="btn btn-danger" disabled={busy}>Desativar 2FA</button>
              </form>
            ) : twoFactor ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm">1. Cadastre a chave no seu autenticador:</p>
                <code className="block break-all rounded border border-[color:var(--color-border)] p-2 text-xs">{twoFactor.secret}</code>
                <p className="text-xs text-[color:var(--color-ink-soft)]">Ou use a URI otpauth:</p>
                <code className="block break-all rounded border border-[color:var(--color-border)] p-2 text-xs">{twoFactor.uri}</code>
                <form
                  className="flex gap-2"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    setBusy(true);
                    try {
                      await postJson("/api/auth/2fa-enable", { code: String(form.get("code") ?? "") });
                      setNotice("2FA ativado.");
                      setTwoFactor(null);
                      await load();
                    } catch (enableError) {
                      setError(enableError instanceof Error ? enableError.message : "Código inválido.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <input className="input" name="code" inputMode="numeric" maxLength={6} placeholder="Código de 6 dígitos" required />
                  <button className="btn btn-primary" disabled={busy}>Confirmar</button>
                </form>
              </div>
            ) : (
              <button
                className="btn mt-3"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const data = await postJson<{ secret: string; uri: string }>("/api/auth/2fa-setup", {});
                    setTwoFactor(data);
                  } catch (setupError) {
                    setError(setupError instanceof Error ? setupError.message : "Falha ao iniciar 2FA.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Ativar 2FA
              </button>
            )}
            <div className="mt-4 border-t border-[color:var(--color-border)] pt-3">
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  try {
                    await postJson("/api/auth/revoke-sessions", {});
                    setNotice("Outras sessões foram encerradas.");
                  } catch (revokeError) {
                    setError(revokeError instanceof Error ? revokeError.message : "Falha ao encerrar sessões.");
                  }
                }}
              >
                Encerrar todas as outras sessões
              </button>
            </div>
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Integração com Obsidian</h2>
            <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">
              Gere um token e configure o plugin (pasta <code>integrations/obsidian</code>). O LUDATOM nunca acessa seu cofre: o plugin
              envia e recebe notas usando o token.
            </p>
            {newToken && (
              <div className="mt-3 rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 p-3 text-xs">
                <p className="font-medium">Token (copie agora, não será exibido novamente):</p>
                <code className="mt-1 block break-all">{newToken}</code>
                <p className="mt-2">Endpoint: <code>/api/v1/notes</code> com cabeçalho <code>Authorization: Bearer &lt;token&gt;</code>.</p>
              </div>
            )}
            <form
              className="mt-3 space-y-2"
              onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                setBusy(true);
                setError(null);
                try {
                  const data = await postJson<{ token: string }>("/api/integrations/obsidian", {
                    name: String(form.get("name") ?? "Meu cofre"),
                    campaignId: String(form.get("campaignId") ?? "") || null,
                    folder: String(form.get("folder") ?? "Ludatom"),
                    vaultName: String(form.get("vaultName") ?? "") || undefined,
                  });
                  setNewToken(data.token);
                  setNotice("Integração criada. Guarde o token.");
                  await load();
                } catch (createError) {
                  setError(createError instanceof Error ? createError.message : "Falha ao criar integração.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <input className="input" name="name" placeholder="Nome da integração" required maxLength={80} />
              <div className="grid grid-cols-2 gap-2">
                <select className="select" name="campaignId" defaultValue="">
                  <option value="">Sem campanha vinculada</option>
                  {campaigns.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>
                      {campaign.name}
                    </option>
                  ))}
                </select>
                <input className="input" name="folder" placeholder="Pasta no cofre" defaultValue="Ludatom" maxLength={120} />
              </div>
              <input className="input" name="vaultName" placeholder="Nome do cofre (opcional)" maxLength={120} />
              <button className="btn btn-primary w-full" disabled={busy}>Gerar token de integração</button>
            </form>
            <ul className="mt-3 space-y-2">
              {configs.map((config) => (
                <li key={config.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[color:var(--color-border)] px-3 py-2 text-xs">
                  <span>
                    <strong>{config.name}</strong> · token {config.tokenPrefix}… · {config.linkedNotes} notas vinculadas
                    <span className="block text-[color:var(--color-ink-soft)]">
                      {config.campaignId ? `campanha ${campaigns.find((campaign) => campaign.id === config.campaignId)?.name ?? config.campaignId}` : "sem campanha"}
                      {" · "}última sincronização: {config.lastSyncAt ? formatDateTime(config.lastSyncAt) : "nunca"}
                    </span>
                  </span>
                  <button
                    className="btn btn-ghost px-2 py-1 text-xs"
                    onClick={async () => {
                      await fetch(`/api/integrations/obsidian/${config.id}`, { method: "DELETE" });
                      setNotice("Token revogado.");
                      await load();
                    }}
                  >
                    Revogar
                  </button>
                </li>
              ))}
              {configs.length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Nenhuma integração configurada.</p>}
            </ul>
          </section>
        </div>
      </div>

      <section className="panel p-5">
        <h2 className="panel-title">Sobre custos e infraestrutura</h2>
        <p className="mt-2 text-sm text-[color:var(--color-ink-soft)]">
          O LUDATOM é gratuito para quem joga: não há assinaturas, créditos ou recursos bloqueados. Quem hospeda a instância paga
          servidor, banco de dados, armazenamento e tráfego. Serviços opcionais (e-mail transacional, provedor de IA, TURN para voz,
          login social) só geram custo se forem configurados. Os detalhes estão em <code>docs/CUSTOS.md</code>.
        </p>
      </section>
    </div>
  );
}
