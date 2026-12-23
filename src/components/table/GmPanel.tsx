"use client";

import { useEffect, useState } from "react";
import { formatDateTime, getJson } from "@/lib/client";
import type { AudioEngine } from "@/lib/audio";
import type { TableState } from "@/lib/tableTypes";

interface GmPanelProps {
  state: TableState;
  onCommand: (command: Record<string, unknown>) => Promise<unknown>;
  selectedIds: string[];
  ensureAudio: () => AudioEngine;
}

const AI_BEHAVIORS = [
  { id: "idle", label: "Parado" },
  { id: "patrol", label: "Patrulhar" },
  { id: "listen", label: "Escutar ruídos" },
  { id: "investigate", label: "Investigar" },
  { id: "chase", label: "Perseguir" },
  { id: "horde", label: "Horda" },
];

export default function GmPanel({ state, onCommand, selectedIds, ensureAudio }: GmPanelProps) {
  const [busy, setBusy] = useState(false);
  const [tokenAssets, setTokenAssets] = useState<Array<{ id: string; name: string; url: string }>>([]);
  useEffect(() => {
    getJson<{ assets: Array<{ id: string; name: string; url: string }> }>("/api/library?kind=token")
      .then((data) => setTokenAssets(data.assets))
      .catch(() => undefined);
  }, []);
  const activeMapId = state.campaign.activeMapId;
  const mapTokens = state.tokens.filter((token) => token.mapId === activeMapId);
  const selectedToken = state.tokens.find((token) => token.id === selectedIds[0]) ?? null;
  const aiConfig = (selectedToken?.ai ?? {}) as { enabled?: boolean; behavior?: string; senses?: number; aggression?: number; speed?: number };

  async function run(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await onCommand(payload);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <section className="rounded-lg border border-[color:var(--color-border)] p-2">
        <h3 className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Interface dos NPCs / IA</h3>
        {selectedToken ? (
          <>
            <p className="mt-1 text-xs">
              Token selecionado: <strong>{selectedToken.name}</strong> ({selectedToken.kind})
            </p>
            <form
              className="mt-2 grid grid-cols-2 gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run({
                  type: "token.update",
                  tokenId: selectedToken.id,
                  patch: {
                    ai: {
                      enabled: form.get("enabled") === "on",
                      behavior: String(form.get("behavior") ?? "idle"),
                      senses: Number(form.get("senses") ?? 8),
                      aggression: Number(form.get("aggression") ?? 0.5),
                      speed: Number(form.get("speed") ?? 1),
                    },
                  },
                });
              }}
            >
              <label className="col-span-2 flex items-center gap-2 text-xs">
                <input type="checkbox" name="enabled" defaultChecked={Boolean(aiConfig.enabled)} />
                IA ativa (desligada = controle manual do mestre)
              </label>
              <select className="select" name="behavior" defaultValue={aiConfig.behavior ?? "idle"} aria-label="Comportamento">
                {AI_BEHAVIORS.map((behavior) => (
                  <option key={behavior.id} value={behavior.id}>
                    {behavior.label}
                  </option>
                ))}
              </select>
              <input className="input" name="senses" type="number" min={1} max={60} defaultValue={aiConfig.senses ?? 8} aria-label="Alcance dos sentidos (células)" title="Alcance dos sentidos (células)" />
              <input className="input" name="aggression" type="number" min={0} max={1} step={0.1} defaultValue={aiConfig.aggression ?? 0.5} aria-label="Agressividade" title="Agressividade (0–1)" />
              <input className="input" name="speed" type="number" min={0.25} max={4} step={0.25} defaultValue={aiConfig.speed ?? 1} aria-label="Velocidade (células por passo)" title="Velocidade (células por passo)" />
              <button className="btn col-span-2" disabled={busy}>
                Salvar IA do token
              </button>
            </form>
            <button
              className="btn btn-primary mt-2 w-full"
              disabled={busy || !activeMapId}
              onClick={() => void run({ type: "ai.step", mapId: activeMapId })}
              title="Executa um passo de IA para todos os NPCs com IA ativa no mapa atual"
            >
              Rodar passo de IA agora
            </button>
            <p className="mt-1 text-[11px] text-[color:var(--color-ink-soft)]">
              A IA roda no servidor, com limite de 60 tokens por passo. Ela move tokens em direção a personagens visíveis (linha de visão
              obstruída por paredes) e nunca atravessa paredes. Você pode desligar a IA e mover o token manualmente a qualquer momento.
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Selecione um token no mapa (clique nele) para configurar a IA.</p>
        )}
      </section>

      <section className="rounded-lg border border-[color:var(--color-border)] p-2">
        <h3 className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Eventos programados</h3>
        <form
          className="mt-2 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const triggerAt = String(form.get("triggerAt") ?? "");
            void run({
              type: "event.schedule",
              title: String(form.get("title") ?? "Evento"),
              description: String(form.get("description") ?? ""),
              kind: String(form.get("kind") ?? "message"),
              triggerAt: triggerAt ? new Date(triggerAt).toISOString() : null,
              payload: {},
            });
            event.currentTarget.reset();
          }}
        >
          <input className="input" name="title" placeholder="Título do evento" required maxLength={140} />
          <div className="grid grid-cols-2 gap-2">
            <select className="select" name="kind" defaultValue="message">
              <option value="message">Mensagem na mesa</option>
              <option value="scare">Susto</option>
              <option value="ambient">Ambiência</option>
              <option value="spawn">Surgimento</option>
              <option value="reveal">Revelação</option>
              <option value="audio">Som</option>
            </select>
            <input className="input" name="triggerAt" type="datetime-local" />
          </div>
          <textarea className="textarea" name="description" rows={2} placeholder="Descrição exibida quando disparar" />
          <button className="btn w-full" disabled={busy}>
            Programar evento
          </button>
        </form>
        <ul className="mt-2 space-y-1">
          {state.scheduledEvents.map((event) => (
            <li key={event.id} className="flex items-center justify-between gap-2 rounded border border-[color:var(--color-border)] px-2 py-1 text-xs">
              <span>
                <strong>{event.title}</strong> <span className="badge ml-1">{event.kind}</span>
                <span className="block text-[color:var(--color-ink-soft)]">
                  {event.executedAt ? `executado ${formatDateTime(event.executedAt)}` : event.triggerAt ? `para ${formatDateTime(event.triggerAt)}` : "sem horário (disparo manual)"}
                </span>
              </span>
              <span className="flex shrink-0 gap-1">
                <button className="btn px-2 py-0.5 text-xs" disabled={busy} onClick={() => void run({ type: "event.trigger", id: event.id })}>
                  disparar
                </button>
                <button className="btn btn-ghost px-2 py-0.5 text-xs" disabled={busy} onClick={() => void run({ type: "event.delete", id: event.id })}>
                  excluir
                </button>
              </span>
            </li>
          ))}
          {state.scheduledEvents.length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Nenhum evento programado.</p>}
        </ul>
        <p className="mt-1 text-[11px] text-[color:var(--color-ink-soft)]">
          Eventos com horário são disparados automaticamente pelo cliente do mestre assim que o horário passa.
        </p>
      </section>

      <section className="rounded-lg border border-[color:var(--color-border)] p-2">
        <h3 className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Sustos e efeitos</h3>
        <div className="mt-2 flex flex-wrap gap-1">
          <button
            className="chip text-xs"
            disabled={busy}
            onClick={() => {
              ensureAudio().setListener(null, null);
              void ensureAudio().play("door");
              void run({ type: "audio.trigger", sound: "door" });
            }}
          >
            🚪 Porta
          </button>
          <button
            className="chip text-xs"
            disabled={busy}
            onClick={() => {
              void ensureAudio().play("gunshot");
              void run({ type: "audio.trigger", sound: "gunshot" });
            }}
          >
            🔫 Tiro
          </button>
          <button
            className="chip text-xs"
            disabled={busy}
            onClick={() => {
              void ensureAudio().play("scream");
              void run({ type: "audio.trigger", sound: "scream" });
            }}
          >
            🎭 Susto
          </button>
          <button
            className="chip text-xs"
            disabled={busy}
            onClick={() => {
              void ensureAudio().play("zombie");
              void run({ type: "audio.trigger", sound: "zombie" });
            }}
          >
            🧟 Zumbi
          </button>
          <button
            className="chip text-xs"
            disabled={busy}
            onClick={() => {
              void ensureAudio().play("thunder");
              void run({ type: "audio.trigger", sound: "thunder" });
            }}
          >
            ⛈ Trovão
          </button>
        </div>
      </section>

      <section className="rounded-lg border border-[color:var(--color-border)] p-2">
        <h3 className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Adicionar token ao mapa</h3>
        {activeMapId ? (
          <form
            className="mt-2 grid grid-cols-2 gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const characterId = String(form.get("characterId") ?? "");
              const character = state.characters.find((item) => item.id === characterId);
              void run({
                type: "token.create",
                mapId: activeMapId,
                name: String(form.get("name") ?? "") || character?.name || "Token",
                kind: String(form.get("kind") ?? "npc"),
                x: Number(form.get("x") ?? 1),
                y: Number(form.get("y") ?? 1),
                imageUrl: String(form.get("imageUrl") ?? "") || character?.imageUrl || null,
                ownerId: character?.ownerId ?? null,
                characterId: characterId || null,
                permissions: { move: character ? "owner" : "gm", view: "all" },
              });
              event.currentTarget.reset();
            }}
          >
            <select className="select col-span-2" name="characterId" defaultValue="" aria-label="Vincular personagem">
              <option value="">Sem ficha vinculada (NPC/monstro)</option>
              {state.characters.map((character) => (
                <option key={character.id} value={character.id}>
                  {character.name} · {character.kind}
                </option>
              ))}
            </select>
            <input className="input" name="name" placeholder="Nome do token" maxLength={80} />
            <select className="select" name="kind" defaultValue="npc" aria-label="Tipo de token">
              <option value="npc">NPC</option>
              <option value="monster">Monstro</option>
              <option value="pc">Personagem</option>
              <option value="object">Objeto</option>
            </select>
            <input className="input" name="x" type="number" step="0.5" min={0} defaultValue={Math.floor((state.maps.find((map) => map.id === activeMapId)?.width ?? 12) / 2)} placeholder="X (célula)" aria-label="Posição X" />
            <input className="input" name="y" type="number" step="0.5" min={0} defaultValue={Math.floor((state.maps.find((map) => map.id === activeMapId)?.height ?? 12) / 2)} placeholder="Y (célula)" aria-label="Posição Y" />
            <select className="select col-span-2" name="imageUrl" defaultValue="" aria-label="Imagem do token">
              <option value="">Sem imagem (medalhão com iniciais)</option>
              {tokenAssets.map((asset) => (
                <option key={asset.id} value={asset.url}>
                  {asset.name}
                </option>
              ))}
            </select>
            <button className="btn btn-primary col-span-2" disabled={busy}>
              Criar token no mapa
            </button>
          </form>
        ) : (
          <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Crie um mapa na preparação da campanha primeiro.</p>
        )}
      </section>

      <section className="rounded-lg border border-[color:var(--color-border)] p-2">
        <h3 className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Tokens neste mapa</h3>
        <div className="mt-2 flex flex-wrap gap-1">
          {mapTokens.length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Nenhum token no mapa.</p>}
          {mapTokens.slice(0, 12).map((token) => (
            <button
              key={token.id}
              className="chip text-xs"
              disabled={busy}
              onClick={() => void run({ type: "token.update", tokenId: token.id, patch: { hiddenFromPlayers: !token.hiddenFromPlayers } })}
              title="Mostrar/ocultar dos jogadores"
            >
              {token.hiddenFromPlayers ? "🙈" : "👁"} {token.name}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-[color:var(--color-ink-soft)]">
          Para adicionar ou remover tokens, use a preparação da campanha ou a cena (duplicar mapa). Tokens criados aqui ficam disponíveis
          imediatamente para a mesa.
        </p>
      </section>
    </div>
  );
}
