"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDateTime, getJson, patchJson, postCommand, postJson } from "@/lib/client";
import type { TableState } from "@/lib/tableTypes";
import { SURVIVAL_MODULES } from "@/lib/types";

interface LibraryMap {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  category: string;
  tags: string[];
  license: string;
  authorName: string | null;
  gridType: string;
  backgroundUrl: string | null;
  wallCount: number;
  lightCount: number;
}

const TABS = ["visao", "participantes", "mapas", "fichas", "diario", "backup"] as const;
type Tab = (typeof TABS)[number];

const SURVIVAL_LABELS: Record<string, string> = {
  hunger: "Fome",
  thirst: "Sede",
  sleep: "Sono",
  temperature: "Temperatura corporal",
  bleeding: "Sangramento",
  fracture: "Fraturas",
  infection: "Infecções",
  disease: "Doenças",
  hygiene: "Higiene",
  stress: "Estresse",
  mentalHealth: "Saúde mental",
};

export default function CampaignPrep({ campaignId, viewerId }: { campaignId: string; viewerId: string }) {
  const [state, setState] = useState<TableState | null>(null);
  const [libraryMaps, setLibraryMaps] = useState<LibraryMap[]>([]);
  const [tab, setTab] = useState<Tab>("visao");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<{ code: string; role: string } | null>(null);
  const [editingEntry, setEditingEntry] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [stateData, mapData] = await Promise.all([
        getJson<TableState>(`/api/campaigns/${campaignId}/state`),
        getJson<{ maps: LibraryMap[] }>("/api/library/maps"),
      ]);
      setState(stateData);
      setLibraryMaps(mapData.maps);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar a campanha.");
    }
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function command(payload: Record<string, unknown>, successMessage?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await postCommand<Record<string, unknown>>(campaignId, payload);
      if (successMessage) setNotice(successMessage);
      await load();
      return result;
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "Ação não permitida.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  if (!state) {
    return (
      <div className="space-y-3">
        {error && <p role="alert" className="rounded-lg border border-[color:var(--color-blood)] px-4 py-2 text-sm">{error}</p>}
        <p className="text-sm text-[color:var(--color-ink-soft)]">Carregando campanha…</p>
      </div>
    );
  }

  const isGm = state.me.role === "gm";
  const settings = state.campaign.settings;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/app" className="text-xs underline">
            ← Painel
          </Link>
          <h1 className="font-display text-3xl">{state.campaign.name}</h1>
          <p className="text-sm text-[color:var(--color-ink-soft)]">
            {state.campaign.systemName} · {state.campaign.visibility === "public" ? "pública" : "privada"} · {state.members.length} participantes
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-primary" href={`/app/mesa/${campaignId}`}>
            Abrir mesa
          </Link>
          {isGm && (
            <a className="btn" href={`/api/campaigns/${campaignId}/export`}>
              Exportar JSON
            </a>
          )}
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

      <nav className="panel flex flex-wrap gap-1 p-2" aria-label="Seções da preparação">
        {TABS.map((item) => (
          <button key={item} className={`tab ${tab === item ? "tab-active" : ""}`} onClick={() => setTab(item)} aria-current={tab === item}>
            {item === "visao" && "Visão geral"}
            {item === "participantes" && "Participantes"}
            {item === "mapas" && "Mapas"}
            {item === "fichas" && "Fichas e modelos"}
            {item === "diario" && "Diário e missões"}
            {item === "backup" && "Backups"}
          </button>
        ))}
      </nav>

      {tab === "visao" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="panel p-5">
            <h2 className="panel-title">Dados da campanha</h2>
            {isGm ? (
              <form
                className="mt-4 space-y-4"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  setBusy(true);
                  try {
                    await patchJson(`/api/campaigns/${campaignId}`, {
                      name: String(form.get("name") ?? ""),
                      description: String(form.get("description") ?? ""),
                      visibility: String(form.get("visibility") ?? "private"),
                      maxPlayers: Number(form.get("maxPlayers") ?? 20),
                      joinPassword: String(form.get("joinPassword") ?? ""),
                      coverUrl: String(form.get("coverUrl") ?? "") || null,
                    });
                    setNotice("Campanha atualizada.");
                    await load();
                  } catch (updateError) {
                    setError(updateError instanceof Error ? updateError.message : "Falha ao salvar.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <div>
                  <label className="label" htmlFor="name">Nome</label>
                  <input className="input" id="name" name="name" defaultValue={state.campaign.name} required maxLength={90} />
                </div>
                <div>
                  <label className="label" htmlFor="description">Descrição</label>
                  <textarea className="textarea" id="description" name="description" rows={3} defaultValue={state.campaign.description} maxLength={2000} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="visibility">Visibilidade</label>
                    <select className="select" id="visibility" name="visibility" defaultValue={state.campaign.visibility}>
                      <option value="private">Privada</option>
                      <option value="public">Pública</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="maxPlayers">Vagas (máx. 20)</label>
                    <input className="input" id="maxPlayers" name="maxPlayers" type="number" min={1} max={20} defaultValue={state.campaign.maxPlayers} />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="coverUrl">URL da capa</label>
                  <input className="input" id="coverUrl" name="coverUrl" defaultValue={state.campaign.coverUrl ?? ""} placeholder="/images/hero.jpg" maxLength={500} />
                </div>
                <div>
                  <label className="label" htmlFor="joinPassword">Nova senha de entrada (vazio = sem senha)</label>
                  <input className="input" id="joinPassword" name="joinPassword" type="password" autoComplete="new-password" maxLength={80} />
                  <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Definir uma senha aqui substitui a anterior.</p>
                </div>
                <button className="btn btn-primary" disabled={busy}>Salvar alterações</button>
              </form>
            ) : (
              <p className="mt-3 text-sm text-[color:var(--color-ink-soft)]">Somente o mestre edita os dados da campanha.</p>
            )}
          </section>

          <div className="space-y-6">
            <section className="panel p-5">
              <h2 className="panel-title">Módulos opcionais de sobrevivência</h2>
              <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">
                Nada é imposto: ative apenas o que seu sistema usa. Vale para toda a mesa.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {SURVIVAL_MODULES.map((module) => {
                  const enabled = Boolean(settings.survival[module]);
                  return (
                    <label key={module} className="flex items-center gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={!isGm || busy}
                        onChange={(event) => command({ type: "settings.update", patch: { survival: { [module]: event.target.checked } } })}
                      />
                      {SURVIVAL_LABELS[module] ?? module}
                    </label>
                  );
                })}
              </div>
            </section>
            <section className="panel p-5">
              <h2 className="panel-title">Mesa e regras</h2>
              <div className="mt-3 space-y-2 text-sm">
                {[
                  { label: "Visão compartilhada (todos veem o mesmo campo de visão)", key: "table", field: "visionMode", value: settings.table.visionMode === "shared" },
                  { label: "Exigir aprovação do mestre para entrar", key: "table", field: "requireApproval", value: settings.table.requireApproval },
                  { label: "Permitir espectadores", key: "table", field: "allowSpectators", value: settings.table.allowSpectators },
                  { label: "Encaixar tokens na grade", key: "table", field: "gridSnap", value: settings.table.gridSnap },
                  { label: "Avançar rodada automaticamente", key: "combat", field: "autoRoundAdvance", value: settings.combat.autoRoundAdvance },
                  { label: "Animar dados em 3D", key: "dice", field: "animate3d", value: settings.dice.animate3d },
                  { label: "Sons de dados", key: "dice", field: "sound", value: settings.dice.sound },
                  { label: "Áudio da mesa habilitado", key: "audio", field: "enabled", value: settings.audio.enabled },
                ].map((option) => (
                  <label key={`${option.key}.${option.field}`} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={option.value}
                      disabled={!isGm || busy}
                      onChange={(event) =>
                        command({
                          type: "settings.update",
                          patch:
                            option.field === "visionMode"
                              ? { table: { visionMode: event.target.checked ? "shared" : "individual" } }
                              : { [option.key]: { [option.field]: event.target.checked } },
                        })
                      }
                    />
                    {option.label}
                  </label>
                ))}
                <div className="pt-2">
                  <label className="label" htmlFor="master-volume">Volume geral do áudio</label>
                  <input
                    id="master-volume"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    defaultValue={settings.audio.master}
                    disabled={!isGm}
                    onMouseUp={(event) => command({ type: "settings.update", patch: { audio: { master: Number((event.target as HTMLInputElement).value) } } })}
                    onTouchEnd={(event) => command({ type: "settings.update", patch: { audio: { master: Number((event.target as HTMLInputElement).value) } } })}
                  />
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === "participantes" && (
        <div className="space-y-6">
          <section className="panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="panel-title">Convidar jogadores</h2>
              {isGm && (
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn" disabled={busy} onClick={async () => {
                    const result = await command({ type: "member.invite", role: "player", maxUses: 0 });
                    if (result?.code) setInvite({ code: String(result.code), role: "player" });
                  }}>
                    Gerar convite de jogador
                  </button>
                  <button className="btn" disabled={busy} onClick={async () => {
                    const result = await command({ type: "member.invite", role: "spectator", maxUses: 0 });
                    if (result?.code) setInvite({ code: String(result.code), role: "spectator" });
                  }}>
                    Convite de espectador
                  </button>
                </div>
              )}
            </div>
            {invite && (
              <p className="mt-3 rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-3 py-2 text-sm">
                Código ({invite.role === "spectator" ? "espectador" : "jogador"}): <strong className="font-mono tracking-widest">{invite.code}</strong> — envie para o
                participante. Ele entra pelo painel em “Entrar com código”. Este código não expira, mas pode ser usado por vários participantes (limite 0 = ilimitado).
              </p>
            )}
            <p className="mt-3 text-xs text-[color:var(--color-ink-soft)]">
              A mesa aceita até {state.campaign.maxPlayers} jogadores ativos, além do mestre. Quando lotada, novos participantes entram em lista de espera.
            </p>
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Participantes ({state.members.length})</h2>
            <ul className="mt-3 space-y-2">
              {state.members.map((member) => (
                <li key={member.userId} className="rounded-lg border border-[color:var(--color-border)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {member.displayName} <span className="text-xs text-[color:var(--color-ink-soft)]">@{member.handle}</span>
                        {member.userId === viewerId && <span className="badge ml-2">você</span>}
                        {member.isOwner && <span className="badge ml-2">mestre responsável</span>}
                        {member.status !== "active" && <span className="badge ml-2">{member.status === "pending" ? "aguardando aprovação" : "lista de espera"}</span>}
                      </p>
                      <p className="text-xs text-[color:var(--color-ink-soft)]">Entrou em {formatDateTime(member.joinedAt)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isGm ? (
                        <>
                          <select
                            className="select max-w-[130px]"
                            value={member.role}
                            disabled={busy || member.isOwner}
                            onChange={(event) => command({ type: "member.update", userId: member.userId, patch: { role: event.target.value } })}
                            aria-label={`Papel de ${member.displayName}`}
                          >
                            <option value="gm">Mestre</option>
                            <option value="player">Jogador</option>
                            <option value="spectator">Espectador</option>
                          </select>
                          {member.status !== "active" && (
                            <button className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => command({ type: "member.update", userId: member.userId, patch: { status: "active" } })}>
                              Aprovar
                            </button>
                          )}
                          {!member.isOwner && (
                            <button className="btn btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => command({ type: "member.remove", userId: member.userId })}>
                              Remover
                            </button>
                          )}
                        </>
                      ) : (
                        <span className="badge">{member.role === "gm" ? "Mestre" : member.role === "spectator" ? "Espectador" : "Jogador"}</span>
                      )}
                    </div>
                  </div>
                  {isGm && !member.isOwner && (
                    <div className="mt-2 flex flex-wrap gap-3 text-xs">
                      {[
                        { key: "controlNpcs", label: "Controlar NPCs" },
                        { key: "drawMaps", label: "Desenhar mapas" },
                        { key: "manageCombat", label: "Gerenciar combate" },
                        { key: "useDice", label: "Rolar dados" },
                        { key: "useVoice", label: "Voz e sons" },
                      ].map((permission) => (
                        <label key={permission.key} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={Boolean(member.permissions[permission.key as keyof typeof member.permissions])}
                            disabled={busy}
                            onChange={(event) =>
                              command({ type: "member.update", userId: member.userId, patch: { permissions: { [permission.key]: event.target.checked } } })
                            }
                          />
                          {permission.label}
                        </label>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === "mapas" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="panel p-5">
            <h2 className="panel-title">Mapas da campanha ({state.maps.length})</h2>
            <ul className="mt-3 space-y-2">
              {state.maps.map((map) => (
                <li key={map.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {map.name} {state.campaign.activeMapId === map.id && <span className="badge ml-1">cena ativa</span>}
                    </p>
                    <p className="text-xs text-[color:var(--color-ink-soft)]">
                      {map.width}×{map.height} células · {map.settings.gridType === "hex" ? "hexagonal" : map.settings.gridType === "none" ? "sem grade" : "quadrada"} ·{" "}
                      {map.shapes.length} elementos
                    </p>
                  </div>
                  {isGm && (
                    <div className="flex flex-wrap gap-1">
                      <button className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => command({ type: "scene.set", mapId: map.id }, "Cena ativa alterada.")}>
                        Tornar ativa
                      </button>
                      <button className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => command({ type: "map.duplicate", mapId: map.id }, "Mapa duplicado.")}>
                        Duplicar
                      </button>
                      <button className="btn btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => command({ type: "map.delete", mapId: map.id }, "Mapa excluído.")}>
                        Excluir
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {isGm && (
              <form
                className="mt-4 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void command({ type: "map.create", name: String(form.get("mapName") ?? "Novo mapa"), width: 24, height: 16 });
                  event.currentTarget.reset();
                }}
              >
                <div className="min-w-[180px] flex-1">
                  <label className="label" htmlFor="mapName">Novo mapa em branco</label>
                  <input className="input" id="mapName" name="mapName" placeholder="Nome do mapa" maxLength={90} />
                </div>
                <button className="btn" disabled={busy}>Criar mapa</button>
              </form>
            )}
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Biblioteca de mapas</h2>
            <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Cada mapa vem com paredes, portas, luzes e objetos editáveis.</p>
            <ul className="mt-3 space-y-2">
              {libraryMaps.map((map) => (
                <li key={map.id} className="flex items-center gap-3 rounded-lg border border-[color:var(--color-border)] p-2">
                  <div className="h-16 w-24 shrink-0 rounded bg-cover bg-center" style={{ backgroundImage: `url('${map.backgroundUrl ?? "/images/hero.jpg"}')` }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{map.name}</p>
                    <p className="text-xs text-[color:var(--color-ink-soft)]">
                      {map.category} · {map.width}×{map.height} · {map.wallCount} paredes/portas · {map.lightCount} luzes · {map.license}
                    </p>
                  </div>
                  <button className="btn px-2 py-1 text-xs" disabled={busy || !isGm} onClick={() => command({ type: "map.import", libraryMapId: map.id }, "Mapa importado para a campanha.")}>
                    Importar
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === "fichas" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="panel p-5">
            <h2 className="panel-title">Personagens e NPCs ({state.characters.length})</h2>
            <ul className="mt-3 space-y-2">
              {state.characters.map((character) => (
                <li key={character.id} className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                  <span>
                    {character.name} <span className="badge ml-1">{character.kind}</span>
                  </span>
                  <span className="text-xs text-[color:var(--color-ink-soft)]">
                    {character.ownerId === viewerId ? "seu" : "de outro participante"}
                    {character.isPrivate ? " · privada" : ""}
                  </span>
                </li>
              ))}
            </ul>
            <form
              className="mt-4 flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void command({
                  type: "character.create",
                  name: String(form.get("charName") ?? "Novo personagem"),
                  kind: String(form.get("kind") ?? "pc"),
                  templateId: String(form.get("templateId") ?? "") || null,
                });
                event.currentTarget.reset();
              }}
            >
              <div className="min-w-[160px] flex-1">
                <label className="label" htmlFor="charName">Nome</label>
                <input className="input" id="charName" name="charName" required maxLength={90} />
              </div>
              <div>
                <label className="label" htmlFor="kind">Tipo</label>
                <select className="select" id="kind" name="kind" defaultValue="pc">
                  <option value="pc">Personagem</option>
                  <option value="npc">NPC</option>
                  <option value="monster">Monstro</option>
                  <option value="creature">Criatura</option>
                  <option value="vehicle">Veículo</option>
                  <option value="organization">Organização</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="templateId">Modelo</label>
                <select className="select" id="templateId" name="templateId" defaultValue="">
                  <option value="">Sem modelo</option>
                  {state.templates
                    .filter((template) => template.isPublic || true)
                    .map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                </select>
              </div>
              <button className="btn btn-primary" disabled={busy}>Criar ficha</button>
            </form>
            <p className="mt-2 text-xs text-[color:var(--color-ink-soft)]">Edite os campos, barras e inventário na aba “Fichas” da mesa.</p>
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Modelos de ficha ({state.templates.length})</h2>
            <ul className="mt-3 space-y-2">
              {state.templates.map((template) => (
                <li key={template.id} className="rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                  <p className="font-medium">{template.name}</p>
                  <p className="text-xs text-[color:var(--color-ink-soft)]">
                    {template.schema.sections.length} seções · {template.schema.sections.reduce((total, section) => total + section.fields.length, 0)} campos
                    {template.isPublic ? " · público" : ""}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-[color:var(--color-ink-soft)]">
              O construtor de fichas fica na aba “Fichas” da mesa: crie seções, campos, barras e listas para o seu sistema.
            </p>
          </section>
        </div>
      )}

      {tab === "diario" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <section className="panel p-5">
            <h2 className="panel-title">Nova entrada</h2>
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void command({
                  type: "journal.save",
                  title: String(form.get("title") ?? ""),
                  body: String(form.get("body") ?? ""),
                  kind: String(form.get("kind") ?? "note"),
                  visibility: String(form.get("visibility") ?? (isGm ? "gm" : "players")),
                });
                event.currentTarget.reset();
              }}
            >
              <div>
                <label className="label" htmlFor="title">Título</label>
                <input className="input" id="title" name="title" required maxLength={140} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="kind">Tipo</label>
                  <select className="select" id="kind" name="kind" defaultValue="note" disabled={!isGm}>
                    <option value="note">Nota</option>
                    <option value="handout">Documento / handout</option>
                    <option value="clue">Pista</option>
                    <option value="quest">Missão</option>
                    <option value="secret">Segredo</option>
                    <option value="timeline">Linha do tempo</option>
                    <option value="npc">NPC</option>
                    <option value="location">Local</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="visibility">Visibilidade</label>
                  <select className="select" id="visibility" name="visibility" defaultValue={isGm ? "gm" : "players"} disabled={!isGm}>
                    <option value="gm">Só o mestre</option>
                    <option value="players">Jogadores</option>
                    <option value="public">Todos</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="body">Conteúdo</label>
                <textarea className="textarea" id="body" name="body" rows={6} maxLength={100000} />
              </div>
              <button className="btn btn-primary" disabled={busy}>Salvar entrada</button>
            </form>
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Entradas ({state.journal.length})</h2>
            <ul className="mt-3 space-y-2">
              {state.journal.map((entry) => (
                <li key={entry.id} className="rounded-lg border border-[color:var(--color-border)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {entry.title} <span className="badge ml-1">{entry.kind}</span>{" "}
                      <span className="badge">{entry.visibility === "gm" ? "secreto" : entry.visibility}</span>
                    </p>
                    <div className="flex gap-1">
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setEditingEntry(editingEntry === entry.id ? null : entry.id)}>
                        {editingEntry === entry.id ? "Fechar" : "Ver / editar"}
                      </button>
                      <button className="btn btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => command({ type: "journal.delete", id: entry.id }, "Entrada removida.")}>
                        Excluir
                      </button>
                    </div>
                  </div>
                  {editingEntry === entry.id && (
                    <form
                      className="mt-3 space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        void command({
                          type: "journal.save",
                          id: entry.id,
                          title: String(form.get("title") ?? entry.title),
                          body: String(form.get("body") ?? ""),
                          kind: isGm ? String(form.get("kind") ?? entry.kind) : "note",
                          visibility: isGm ? String(form.get("visibility") ?? entry.visibility) : "players",
                          pinned: entry.pinned,
                        });
                        setEditingEntry(null);
                      }}
                    >
                      <input className="input" name="title" defaultValue={entry.title} maxLength={140} />
                      <textarea className="textarea" name="body" rows={8} defaultValue={entry.body} maxLength={100000} />
                      {isGm && (
                        <div className="grid grid-cols-2 gap-2">
                          <select className="select" name="kind" defaultValue={entry.kind}>
                            {["note", "handout", "clue", "quest", "secret", "timeline", "npc", "location"].map((kind) => (
                              <option key={kind} value={kind}>
                                {kind}
                              </option>
                            ))}
                          </select>
                          <select className="select" name="visibility" defaultValue={entry.visibility}>
                            <option value="gm">Só o mestre</option>
                            <option value="players">Jogadores</option>
                            <option value="public">Todos</option>
                          </select>
                        </div>
                      )}
                      <button className="btn btn-primary" disabled={busy}>Salvar</button>
                    </form>
                  )}
                </li>
              ))}
              {state.journal.length === 0 && <p className="text-sm text-[color:var(--color-ink-soft)]">Nenhuma entrada ainda.</p>}
            </ul>
          </section>
        </div>
      )}

      {tab === "backup" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="panel p-5">
            <h2 className="panel-title">Backups e restauração</h2>
            {isGm ? (
              <>
                <button
                  className="btn btn-primary mt-3"
                  disabled={busy}
                  onClick={() => command({ type: "snapshot.create", label: `Backup manual ${new Date().toLocaleString("pt-BR")}` }, "Backup criado.")}
                >
                  Criar backup agora
                </button>
                <ul className="mt-4 space-y-2">
                  {state.snapshots.map((snapshot) => (
                    <li key={snapshot.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm">
                      <span>
                        {snapshot.label}
                        <span className="ml-2 text-xs text-[color:var(--color-ink-soft)]">
                          {formatDateTime(snapshot.createdAt)} · {(snapshot.sizeBytes / 1024).toFixed(1)} KB · {snapshot.kind}
                        </span>
                      </span>
                      <button
                        className="btn px-2 py-1 text-xs"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm("Restaurar este backup? O estado atual será salvo antes em um backup automático.")) {
                            void command({ type: "snapshot.restore", snapshotId: snapshot.id }, "Backup restaurado.");
                          }
                        }}
                      >
                        Restaurar
                      </button>
                    </li>
                  ))}
                  {state.snapshots.length === 0 && <p className="text-sm text-[color:var(--color-ink-soft)]">Nenhum backup ainda.</p>}
                </ul>
              </>
            ) : (
              <p className="mt-3 text-sm text-[color:var(--color-ink-soft)]">Backups são exclusivos do mestre.</p>
            )}
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Exportar e importar</h2>
            <p className="mt-2 text-sm text-[color:var(--color-ink-soft)]">
              A exportação gera um JSON com mapas, tokens, fichas, inventário, diário, encontros e eventos. Importar cria uma
              <strong> nova campanha</strong> com esses dados.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a className={`btn ${isGm ? "" : "pointer-events-none opacity-50"}`} href={`/api/campaigns/${campaignId}/export`}>
                Baixar JSON da campanha
              </a>
            </div>
            <form
              className="mt-5 space-y-2"
              onSubmit={async (event) => {
                event.preventDefault();
                const file = new FormData(event.currentTarget).get("file");
                if (!(file instanceof File)) return;
                setBusy(true);
                setError(null);
                try {
                  const text = await file.text();
                  const result = await postJson<{ campaignId: string; counts: Record<string, number> }>("/api/campaigns/import", JSON.parse(text));
                  setNotice(`Campanha importada: ${JSON.stringify(result.counts)}`);
                } catch (importError) {
                  setError(importError instanceof Error ? importError.message : "Falha ao importar.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="label" htmlFor="file">Importar arquivo JSON</label>
              <input className="input" id="file" name="file" type="file" accept="application/json" />
              <button className="btn" disabled={busy}>Importar como nova campanha</button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
