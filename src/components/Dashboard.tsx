"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDateTime, getJson, postJson } from "@/lib/client";

interface CampaignEntry {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  systemName: string;
  visibility: "private" | "public";
  maxPlayers: number;
  archived: boolean;
  updatedAt: string;
  role: string | null;
  status?: string;
  memberCount: number;
  mapCount: number;
  isOwner?: boolean;
}

interface SystemEntry {
  id: string;
  name: string;
  description: string;
  diceStyle: string;
}

interface FriendEntry {
  id: string;
  userId: string;
  displayName: string;
  handle: string;
  status: string;
}

interface AssetEntry {
  id: string;
  kind: string;
  name: string;
  url: string;
  category: string;
  authorName: string | null;
}

export default function Dashboard({ userName }: { userName: string }) {
  const [campaigns, setCampaigns] = useState<CampaignEntry[]>([]);
  const [discoverable, setDiscoverable] = useState<CampaignEntry[]>([]);
  const [systems, setSystems] = useState<SystemEntry[]>([]);
  const [friends, setFriends] = useState<{ friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[]; blocked: FriendEntry[] }>({
    friends: [],
    incoming: [],
    outgoing: [],
    blocked: [],
  });
  const [assets, setAssets] = useState<AssetEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [friendHandle, setFriendHandle] = useState("");

  const load = useCallback(async () => {
    try {
      const [campaignData, friendData, libraryData] = await Promise.all([
        getJson<{ campaigns: CampaignEntry[]; discoverable: CampaignEntry[]; systems: SystemEntry[] }>("/api/campaigns"),
        getJson<{ friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[]; blocked: FriendEntry[] }>("/api/friends"),
        getJson<{ assets: AssetEntry[] }>("/api/library?sort=recent"),
      ]);
      setCampaigns(campaignData.campaigns);
      setDiscoverable(campaignData.discoverable);
      setSystems(campaignData.systems);
      setFriends(friendData);
      setAssets(libraryData.assets.slice(0, 6));
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar o painel.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createCampaign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const result = await postJson<{ campaign: { id: string } }>("/api/campaigns", {
        name: String(form.get("name") ?? ""),
        description: String(form.get("description") ?? ""),
        systemId: String(form.get("systemId") ?? "") || null,
        visibility: String(form.get("visibility") ?? "private"),
        maxPlayers: Number(form.get("maxPlayers") ?? 20),
        joinPassword: String(form.get("joinPassword") ?? "") || undefined,
      });
      window.location.href = `/app/campanhas/${result.campaign.id}`;
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Não foi possível criar a campanha.");
      setBusy(false);
    }
  }

  async function joinByCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await postJson<{ campaignId: string; status: string; notice?: string }>(`/api/invites/${joinCode.trim().toUpperCase()}`, {
        password: joinPassword || undefined,
      });
      setNotice(result.notice ?? "Você entrou na campanha.");
      setJoinCode("");
      setJoinPassword("");
      await load();
      window.location.href = `/app/mesa/${result.campaignId}`;
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "Convite inválido.");
    } finally {
      setBusy(false);
    }
  }

  async function joinPublic(campaignId: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await postJson<{ campaignId: string; status: string; notice?: string }>(`/api/campaigns/${campaignId}/join`, {
        password: joinPassword || undefined,
      });
      setNotice(result.notice ?? "Você entrou na campanha.");
      setJoinPassword("");
      await load();
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "Não foi possível entrar.");
    } finally {
      setBusy(false);
    }
  }

  async function friendAction(action: string, payload: Record<string, unknown>) {
    setError(null);
    try {
      await postJson("/api/friends", { action, ...payload });
      await load();
    } catch (friendError) {
      setError(friendError instanceof Error ? friendError.message : "Ação indisponível.");
    }
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Bem-vindo, {userName}</h1>
          <p className="text-sm text-[color:var(--color-ink-soft)]">
            Crie sua campanha, chame seus jogadores e abra a mesa. Tudo é salvo automaticamente no servidor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => setShowCreate((open) => !open)} aria-expanded={showCreate}>
            {showCreate ? "Fechar" : "Nova campanha"}
          </button>
          <Link className="btn" href="/app/biblioteca">
            Biblioteca
          </Link>
        </div>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-[color:var(--color-blood)] bg-[color:var(--color-blood)]/10 px-4 py-2 text-sm">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-4 py-2 text-sm">
          {notice}
        </p>
      )}

      {showCreate && (
        <section className="panel p-5">
          <h2 className="panel-title">Criar campanha</h2>
          <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={createCampaign}>
            <div className="md:col-span-2">
              <label className="label" htmlFor="name">
                Nome da campanha
              </label>
              <input className="input" id="name" name="name" required minLength={2} maxLength={90} placeholder="Ex.: Últimos Dias — Capítulo 1" />
            </div>
            <div className="md:col-span-2">
              <label className="label" htmlFor="description">
                Descrição
              </label>
              <textarea className="textarea" id="description" name="description" rows={3} maxLength={2000} placeholder="Tom da campanha, premissa, regras da casa…" />
            </div>
            <div>
              <label className="label" htmlFor="systemId">
                Sistema de RPG
              </label>
              <select className="select" id="systemId" name="systemId" defaultValue="">
                <option value="">Sistema próprio (defino as regras)</option>
                {systems.map((system) => (
                  <option key={system.id} value={system.id}>
                    {system.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Criamos um modelo de ficha inicial conforme o sistema (você pode editar tudo).</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="visibility">
                  Visibilidade
                </label>
                <select className="select" id="visibility" name="visibility" defaultValue="private">
                  <option value="private">Privada (convites)</option>
                  <option value="public">Pública (descobrir)</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="maxPlayers">
                  Vagas de jogador
                </label>
                <input className="input" id="maxPlayers" name="maxPlayers" type="number" min={1} max={20} defaultValue={20} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="joinPassword">
                Senha para entrar (opcional)
              </label>
              <input className="input" id="joinPassword" name="joinPassword" type="password" autoComplete="new-password" maxLength={80} />
            </div>
            <div className="flex items-end">
              <button className="btn btn-primary w-full" disabled={busy}>
                {busy ? "Criando…" : "Criar campanha e abrir preparação"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-xl">Minhas campanhas</h2>
          <form className="flex flex-wrap items-center gap-2" onSubmit={joinByCode}>
            <input
              className="input max-w-[190px]"
              placeholder="Código do convite"
              value={joinCode}
              onChange={(event) => setJoinCode(event.target.value)}
              aria-label="Código do convite"
            />
            <input
              className="input max-w-[150px]"
              placeholder="Senha (opcional)"
              type="password"
              value={joinPassword}
              onChange={(event) => setJoinPassword(event.target.value)}
              aria-label="Senha da campanha"
            />
            <button className="btn" disabled={busy || !joinCode.trim()}>
              Entrar
            </button>
          </form>
        </div>

        {loading ? (
          <p className="text-sm text-[color:var(--color-ink-soft)]">Carregando…</p>
        ) : campaigns.length === 0 ? (
          <div className="panel p-6 text-sm text-[color:var(--color-ink-soft)]">
            Você ainda não participa de campanhas. Use <strong>Nova campanha</strong> para criar a primeira — ou entre com um código de convite.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {campaigns.map((campaign) => (
              <article key={campaign.id} className="panel flex flex-col overflow-hidden">
                <div
                  className="h-28 bg-cover bg-center"
                  style={{
                    backgroundImage: `url('${campaign.coverUrl ?? "/images/hero.jpg"}')`,
                    backgroundColor: "var(--color-leather)",
                  }}
                  aria-hidden
                />
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-lg leading-tight">{campaign.name}</h3>
                    <span className="badge">{campaign.role === "gm" ? "Mestre" : campaign.role === "spectator" ? "Espectador" : "Jogador"}</span>
                  </div>
                  <p className="text-xs text-[color:var(--color-ink-soft)]">{campaign.systemName}</p>
                  {campaign.description && <p className="line-clamp-2 text-sm text-[color:var(--color-ink-soft)]">{campaign.description}</p>}
                  <p className="mt-auto text-xs text-[color:var(--color-ink-soft)]">
                    {campaign.memberCount} participantes · {campaign.mapCount} mapas · {campaign.visibility === "public" ? "pública" : "privada"}
                  </p>
                  <p className="text-[11px] text-[color:var(--color-ink-soft)]">Atualizada em {formatDateTime(campaign.updatedAt)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link className="btn btn-primary flex-1" href={`/app/mesa/${campaign.id}`}>
                      Abrir mesa
                    </Link>
                    {(campaign.isOwner || campaign.role === "gm") && (
                      <Link className="btn" href={`/app/campanhas/${campaign.id}`}>
                        Preparar
                      </Link>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-5">
          <h2 className="panel-title">Amigos e convites</h2>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (friendHandle.trim()) void friendAction("request", { handle: friendHandle });
              setFriendHandle("");
            }}
          >
            <input
              className="input"
              placeholder="@handle do jogador"
              value={friendHandle}
              onChange={(event) => setFriendHandle(event.target.value)}
              aria-label="Handle do jogador"
            />
            <button className="btn" disabled={!friendHandle.trim()}>
              Adicionar
            </button>
          </form>
          {friends.incoming.length > 0 && (
            <div className="mt-4">
              <h3 className="label">Pedidos recebidos</h3>
              <ul className="space-y-2">
                {friends.incoming.map((person) => (
                  <li key={person.id} className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                    <span>
                      {person.displayName} <span className="text-[color:var(--color-ink-soft)]">@{person.handle}</span>
                    </span>
                    <span className="flex gap-1">
                      <button className="btn px-2 py-1 text-xs" onClick={() => friendAction("accept", { id: person.id })}>
                        Aceitar
                      </button>
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => friendAction("decline", { id: person.id })}>
                        Recusar
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4">
            <h3 className="label">Seus amigos</h3>
            {friends.friends.length === 0 ? (
              <p className="text-sm text-[color:var(--color-ink-soft)]">Nenhum amigo ainda. Adicione pelo @handle.</p>
            ) : (
              <ul className="space-y-2">
                {friends.friends.map((person) => (
                  <li key={person.id} className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                    <span>
                      {person.displayName} <span className="text-[color:var(--color-ink-soft)]">@{person.handle}</span>
                    </span>
                    <span className="flex gap-1">
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => friendAction("remove", { id: person.id })}>
                        Remover
                      </button>
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => friendAction("block", { userId: person.userId })}>
                        Bloquear
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {friends.outgoing.length > 0 && (
              <p className="mt-3 text-xs text-[color:var(--color-ink-soft)]">{friends.outgoing.length} pedido(s) enviado(s) aguardando resposta.</p>
            )}
          </div>
        </section>

        <div className="space-y-6">
          {discoverable.length > 0 && (
            <section className="panel p-5">
              <h2 className="panel-title">Campanhas públicas</h2>
              <p className="text-xs text-[color:var(--color-ink-soft)]">Entre diretamente (pode exigir senha ou aprovação do mestre).</p>
              <ul className="mt-3 space-y-2">
                {discoverable.slice(0, 6).map((campaign) => (
                  <li key={campaign.id} className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{campaign.name}</span>
                      <span className="text-xs text-[color:var(--color-ink-soft)]">
                        {campaign.systemName} · {campaign.memberCount} participantes
                      </span>
                    </span>
                    <button className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => joinPublic(campaign.id)}>
                      Participar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel p-5">
            <h2 className="panel-title">Novidades da biblioteca</h2>
            {assets.length === 0 ? (
              <p className="mt-2 text-sm text-[color:var(--color-ink-soft)]">Nada publicado ainda.</p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {assets.map((asset) => (
                  <li key={asset.id} className="overflow-hidden rounded-lg border border-[color:var(--color-border)]">
                    <div className="h-20 bg-cover bg-center" style={{ backgroundImage: `url('${asset.url}')` }} aria-hidden />
                    <p className="truncate px-2 py-1 text-xs">{asset.name}</p>
                  </li>
                ))}
              </ul>
            )}
            <Link className="btn mt-4 w-full" href="/app/biblioteca">
              Abrir biblioteca
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
