"use client";

import Link from "next/link";
import dynamicImport from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MapCanvas from "@/components/table/MapCanvas";
import SidePanel from "@/components/table/SidePanel";
import type { CanvasTool } from "@/components/table/MapCanvas";
import { getJson, postCommand } from "@/lib/client";
import { createAudioEngine } from "@/lib/audio";
import type { AudioEngine } from "@/lib/audio";
import type { TableState } from "@/lib/tableTypes";
import type { RoomEvent } from "@/lib/types";

const ThreeExplorer = dynamicImport(() => import("@/components/table/ThreeExplorer"), { ssr: false });

const TOOLS: Array<{ id: CanvasTool; label: string; icon: string; gmOnly?: boolean }> = [
  { id: "select", label: "Selecionar / mover", icon: "✥" },
  { id: "measure", label: "Medir distância", icon: "📏" },
  { id: "wall", label: "Parede", icon: "▬", gmOnly: true },
  { id: "door", label: "Porta", icon: "🚪", gmOnly: true },
  { id: "secretDoor", label: "Porta secreta", icon: "✧", gmOnly: true },
  { id: "window", label: "Janela", icon: "▥", gmOnly: true },
  { id: "light", label: "Fonte de luz", icon: "🕯", gmOnly: true },
  { id: "object", label: "Objeto", icon: "📦", gmOnly: true },
  { id: "terrain", label: "Terreno", icon: "🌿", gmOnly: true },
  { id: "text", label: "Anotação", icon: "✎", gmOnly: true },
  { id: "reveal", label: "Revelar área", icon: "☀", gmOnly: true },
  { id: "hide", label: "Esconder área", icon: "🌑", gmOnly: true },
  { id: "erase", label: "Apagar elemento", icon: "🧽", gmOnly: true },
];

export default function TableRoom({ campaignId, viewerId }: { campaignId: string; viewerId: string }) {
  const [state, setState] = useState<TableState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tool, setTool] = useState<CanvasTool>("select");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showGmLayer, setShowGmLayer] = useState(true);
  const [playerPreview, setPlayerPreview] = useState(false);
  const [show3d, setShow3d] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [scare, setScare] = useState(false);
  const [diceFlash, setDiceFlash] = useState<{ formula: string; total: number; displayName: string } | null>(null);
  const [rolling, setRolling] = useState(false);
  const stateRef = useRef<TableState | null>(null);
  const cursorRef = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listenersRef = useRef(new Map<string, (payload: Record<string, unknown>) => void>());
  const audioRef = useRef<AudioEngine | null>(null);
  const triggeredRef = useRef<Set<string>>(new Set());
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  stateRef.current = state;

  const reportError = useCallback((message: string) => {
    setError(message);
    if (errorTimer.current) clearTimeout(errorTimer.current);
    errorTimer.current = setTimeout(() => setError(null), 6000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await getJson<TableState>(`/api/campaigns/${campaignId}/state`);
      setState(data);
      cursorRef.current = data.cursor;
    } catch (refreshError) {
      reportError(refreshError instanceof Error ? refreshError.message : "Falha ao carregar a mesa.");
    }
  }, [campaignId, reportError]);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      void refresh();
    }, 180);
  }, [refresh]);

  const onCommand = useCallback(
    async (command: Record<string, unknown>) => {
      try {
        const result = await postCommand<Record<string, unknown>>(campaignId, command);
        scheduleRefresh();
        return result;
      } catch (commandError) {
        reportError(commandError instanceof Error ? commandError.message : "Ação não permitida.");
        void refresh();
        return null;
      }
    },
    [campaignId, refresh, reportError, scheduleRefresh],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Realtime subscription (SSE with durable event log + cursor replay).
  useEffect(() => {
    let source: EventSource | null = null;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const handleEvent = (event: RoomEvent) => {
      const payload = event.payload as Record<string, unknown>;
      if (payload.redacted) return;
      if (event.type === "dice.rolled") {
        const result = payload.result as { total?: number; formula?: string } | undefined;
        setDiceFlash({ formula: String(payload.label ?? result?.formula ?? ""), total: Number(result?.total ?? 0), displayName: String(payload.displayName ?? "") });
        void audioRef.current?.play("dice");
      }
      if (event.type === "audio.trigger") {
        void audioRef.current?.play(String(payload.sound ?? "wind"), { x: payload.x as number | null, y: payload.y as number | null, spatial: true });
      }
      if (event.type === "system.notice") {
        if (payload.eventKind === "scare") {
          setScare(true);
          setTimeout(() => setScare(false), 1500);
          void audioRef.current?.play("scream");
        } else if (typeof payload.text === "string") {
          setNotice(payload.text);
          setTimeout(() => setNotice(null), 5000);
        }
      }
      if (event.type === "voice.signal") {
        listenersRef.current.get("voice.signal")?.(payload);
      }
      scheduleRefresh();
    };

    const connect = () => {
      source = new EventSource(`/api/campaigns/${campaignId}/stream?cursor=${cursorRef.current}`);
      source.onopen = () => setConnected(true);
      source.addEventListener("room", (raw) => {
        try {
          handleEvent(JSON.parse((raw as MessageEvent).data) as RoomEvent);
        } catch {
          // ignore malformed frames
        }
      });
      source.onerror = () => {
        setConnected(false);
        source?.close();
        if (!stopped) retry = setTimeout(connect, 2500);
      };
    };
    connect();

    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      source?.close();
    };
  }, [campaignId, scheduleRefresh]);

  // GM-side runner for scheduled events.
  useEffect(() => {
    if (!state || state.me.role !== "gm") return;
    const interval = setInterval(() => {
      const current = stateRef.current;
      if (!current || current.me.role !== "gm") return;
      const now = Date.now();
      for (const event of current.scheduledEvents) {
        if (event.executedAt || !event.triggerAt) continue;
        if (new Date(event.triggerAt).getTime() > now) continue;
        if (triggeredRef.current.has(event.id)) continue;
        triggeredRef.current.add(event.id);
        void onCommand({ type: "event.trigger", id: event.id });
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [onCommand, state]);

  const activeMap = useMemo(
    () => (state ? state.maps.find((map) => map.id === state.campaign.activeMapId) ?? state.maps[0] ?? null : null),
    [state],
  );
  const isGm = state?.me.role === "gm";

  const registerRoomListener = useCallback((type: string, handler: (payload: Record<string, unknown>) => void) => {
    listenersRef.current.set(type, handler);
    return () => {
      listenersRef.current.delete(type);
    };
  }, []);

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = createAudioEngine();
    audioRef.current.setMasterVolume(state?.campaign.settings.audio.master ?? 0.6);
    return audioRef.current;
  }, [state?.campaign.settings.audio.master]);

  // Spatial audio: the listener sits at the viewer's own token on the active map.
  useEffect(() => {
    if (!state || !audioRef.current) return;
    const own = state.tokens.find(
      (token) => token.mapId === state.campaign.activeMapId && (token.ownerId === viewerId || token.characterId === state.me.characterId),
    );
    audioRef.current.setListener(own?.x ?? null, own?.y ?? null);
  }, [state, viewerId]);

  if (!state) {
    return (
      <div className="space-y-3">
        {error && <p className="rounded-lg border border-[color:var(--color-blood)] px-4 py-2 text-sm">{error}</p>}
        <p className="text-sm text-[color:var(--color-ink-soft)]">Abrindo a mesa…</p>
      </div>
    );
  }

  const activeEncounter = state.encounters.find((encounter) => encounter.isActive) ?? null;

  return (
    <div className="flex h-[calc(100vh-2.5rem)] flex-col gap-3 lg:h-[calc(100vh-2.5rem)]">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link href="/app" className="text-xs underline">
              ← Painel
            </Link>
            <h1 className="font-display truncate text-xl">{state.campaign.name}</h1>
            <span className={`badge ${connected ? "border-[color:var(--color-moss)]" : "border-[color:var(--color-blood)]"}`}>
              {connected ? "● em tempo real" : "○ reconectando"}
            </span>
          </div>
          <p className="truncate text-xs text-[color:var(--color-ink-soft)]">
            {state.campaign.systemName} · você é {state.me.role === "gm" ? "mestre" : state.me.role === "spectator" ? "espectador" : "jogador"} ·{" "}
            {state.online.length} online · {state.members.length} participantes
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isGm && state.maps.length > 1 && (
            <select
              className="select max-w-[170px]"
              value={activeMap?.id ?? ""}
              onChange={(event) => onCommand({ type: "scene.set", mapId: event.target.value })}
              aria-label="Cena ativa"
            >
              {state.maps.map((map) => (
                <option key={map.id} value={map.id}>
                  {map.name}
                </option>
              ))}
            </select>
          )}
          {isGm && (
            <button className={`btn px-2 py-1 text-xs ${playerPreview ? "chip-active" : ""}`} onClick={() => setPlayerPreview((value) => !value)} title="Ver como um jogador (neblina e visão)">
              👁 Visão de jogador
            </button>
          )}
          {isGm && activeMap && (
            <button
              className={`btn px-2 py-1 text-xs ${showGmLayer ? "chip-active" : ""}`}
              onClick={() => setShowGmLayer((value) => !value)}
              title="Exibir camada secreta do mestre"
            >
              ✦ Camada do mestre
            </button>
          )}
          <button className={`btn px-2 py-1 text-xs ${show3d ? "chip-active" : ""}`} onClick={() => setShow3d((value) => !value)}>
            🧭 Explorar 3D
          </button>
          <button className="btn px-2 py-1 text-xs lg:hidden" onClick={() => setPanelOpen((value) => !value)}>
            {panelOpen ? "Ocultar painel" : "Mostrar painel"}
          </button>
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
      {diceFlash && (
        <button
          className={`self-start rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-3 py-1 text-sm ${rolling ? "dice-tumble" : ""}`}
          onClick={() => setDiceFlash(null)}
          title="Fechar"
        >
          🎲 {diceFlash.displayName} rolou {diceFlash.formula || "dados"}: <strong>{diceFlash.total}</strong>
        </button>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        <section className="flex min-h-[340px] flex-1 flex-col gap-2">
          {(isGm || state.me.permissions.drawMaps) && activeMap && (
            <div className="panel flex flex-wrap items-center gap-1 p-1.5">
              {TOOLS.filter((item) => !item.gmOnly || isGm).map((item) => (
                <button
                  key={item.id}
                  className={`chip text-xs ${tool === item.id ? "chip-active" : ""}`}
                  onClick={() => setTool(item.id)}
                  title={item.label}
                  aria-pressed={tool === item.id}
                >
                  <span aria-hidden>{item.icon}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              ))}
              <button
                className="chip ml-auto text-xs"
                onClick={() => onCommand({ type: "map.fog", mapId: activeMap.id, action: "toggle" })}
                title="Ligar/desligar neblina de guerra"
              >
                🌫 Neblina {activeMap.fog.enabled ? "ligada" : "desligada"}
              </button>
              <button
                className="chip text-xs"
                onClick={() => onCommand({ type: "map.fog", mapId: activeMap.id, action: "mode", mode: activeMap.fog.mode === "manual" ? "auto" : "manual" })}
                title="Modo de revelação"
              >
                Modo: {activeMap.fog.mode === "auto" ? "automático" : "manual"}
              </button>
            </div>
          )}

          {show3d && activeMap ? (
            <div className="min-h-0 flex-1">
              <ThreeExplorer
                map={activeMap}
                tokens={state.tokens.filter((token) => token.mapId === activeMap.id)}
                playerPosition={
                  state.tokens.find((token) => token.mapId === activeMap.id && (token.ownerId === viewerId || token.characterId === state.me.characterId)) ?? null
                }
                onExit={() => setShow3d(false)}
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1">
              <MapCanvas
                state={state}
                selectedIds={selectedIds}
                onSelect={setSelectedIds}
                onCommand={onCommand}
                tool={tool}
                showGmLayer={showGmLayer}
                playerPreview={playerPreview}
              />
            </div>
          )}
        </section>

        {panelOpen && (
          <aside className="flex max-h-[70vh] min-h-0 w-full flex-col lg:max-h-none lg:w-[390px]">
            <SidePanel
              state={state}
              activeEncounter={activeEncounter}
              selectedIds={selectedIds}
              onCommand={onCommand}
              registerRoomListener={registerRoomListener}
              ensureAudio={ensureAudio}
              onDiceRollStart={() => {
                setRolling(true);
                setTimeout(() => setRolling(false), 800);
              }}
              onRollSound={() => void audioRef.current?.play("dice")}
            />
          </aside>
        )}
      </div>

      {scare && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-black/85 text-center text-[color:var(--color-blood)]">
          <p className="font-display animate-pulse text-5xl tracking-widest">SUSTO!</p>
        </div>
      )}
    </div>
  );
}
