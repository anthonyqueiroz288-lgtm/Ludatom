"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GmPanel from "@/components/table/GmPanel";
import SheetPanel from "@/components/table/SheetPanel";
import { clamp } from "@/lib/utils";
import { formatTime } from "@/lib/client";
import type { AudioEngine } from "@/lib/audio";
import type { EncounterSummary, TableState, TokenSummary } from "@/lib/tableTypes";

interface SidePanelProps {
  state: TableState;
  activeEncounter: EncounterSummary | null;
  selectedIds: string[];
  onCommand: (command: Record<string, unknown>) => Promise<unknown>;
  registerRoomListener: (type: string, handler: (payload: Record<string, unknown>) => void) => () => void;
  ensureAudio: () => AudioEngine;
  onDiceRollStart: () => void;
  onRollSound: () => void;
}

type Tab = "chat" | "dados" | "combate" | "fichas" | "mestre" | "audio";

const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100];

function iceServers(): RTCIceServer[] {
  const raw = process.env.NEXT_PUBLIC_ICE_SERVERS ?? "stun:stun.l.google.com:19302";
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [urls, username, credential] = entry.split("|");
      return username && credential ? { urls, username, credential } : { urls };
    });
}

export default function SidePanel({
  state,
  activeEncounter,
  selectedIds,
  onCommand,
  registerRoomListener,
  ensureAudio,
  onDiceRollStart,
  onRollSound,
}: SidePanelProps) {
  const [tab, setTab] = useState<Tab>("chat");
  const isGm = state.me.role === "gm";

  return (
    <div className="panel flex min-h-0 flex-1 flex-col overflow-hidden">
      <nav className="flex flex-wrap gap-1 border-b border-[color:var(--color-border)] p-1.5" aria-label="Painéis da mesa">
        {(["chat", "dados", "combate", "fichas", "mestre", "audio"] as Tab[]).map((item) => (
          <button key={item} className={`tab ${tab === item ? "tab-active" : ""}`} onClick={() => setTab(item)} aria-current={tab === item}>
            {item === "chat" && "💬 Chat"}
            {item === "dados" && "🎲 Dados"}
            {item === "combate" && "⚔ Combate"}
            {item === "fichas" && "📜 Fichas"}
            {item === "mestre" && "🧙 Mestre"}
            {item === "audio" && "🔊 Áudio"}
          </button>
        ))}
      </nav>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "chat" && <ChatTab state={state} onCommand={onCommand} registerRoomListener={registerRoomListener} />}
        {tab === "dados" && <DiceTab state={state} onCommand={onCommand} onDiceRollStart={onDiceRollStart} onRollSound={onRollSound} />}
        {tab === "combate" && (
          <CombatTab state={state} activeEncounter={activeEncounter} selectedIds={selectedIds} onCommand={onCommand} />
        )}
        {tab === "fichas" && <SheetPanel state={state} onCommand={onCommand} />}
        {tab === "mestre" &&
          (isGm ? <GmPanel state={state} onCommand={onCommand} selectedIds={selectedIds} ensureAudio={ensureAudio} /> : (
            <p className="text-sm text-[color:var(--color-ink-soft)]">As ferramentas do mestre são visíveis apenas para quem conduz a mesa.</p>
          ))}
        {tab === "audio" && <AudioTab state={state} onCommand={onCommand} ensureAudio={ensureAudio} />}
      </div>
    </div>
  );
}

/* ------------------------------- chat ------------------------------- */

function ChatTab({
  state,
  onCommand,
  registerRoomListener,
}: {
  state: TableState;
  onCommand: SidePanelProps["onCommand"];
  registerRoomListener: SidePanelProps["registerRoomListener"];
}) {
  const [channel, setChannel] = useState<"public" | "gm" | "direct">("public");
  const [recipient, setRecipient] = useState<string>("");
  const [text, setText] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [radio, setRadio] = useState(false);
  const [proximity, setProximity] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const peersRef = useRef(new Map<string, RTCPeerConnection>());
  const audioElsRef = useRef(new Map<string, HTMLAudioElement>());
  const micRef = useRef<MediaStream | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const isGm = state.me.role === "gm";

  const sendSignal = useCallback(
    (targetUserId: string, data: Record<string, unknown>) => {
      void onCommand({ type: "voice.signal", targetUserId, data });
    },
    [onCommand],
  );

  const createPeer = useCallback(
    (peerId: string) => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;
      const peer = new RTCPeerConnection({ iceServers: iceServers() });
      peersRef.current.set(peerId, peer);
      peer.onicecandidate = (event) => {
        if (event.candidate) void sendSignal(peerId, { type: "ice", candidate: event.candidate.toJSON() });
      };
      peer.ontrack = (event) => {
        const [stream] = event.streams;
        let element = audioElsRef.current.get(peerId);
        if (!element) {
          element = document.createElement("audio");
          element.autoplay = true;
          element.setAttribute("playsinline", "true");
          audioElsRef.current.set(peerId, element);
        }
        element.srcObject = stream;
        void element.play().catch(() => setVoiceError("O navegador bloqueou o áudio remoto: interaja com a página."));
      };
      if (micRef.current) {
        for (const track of micRef.current.getTracks()) peer.addTrack(track, micRef.current);
      }
      return peer;
    },
    [sendSignal],
  );

  const handleSignal = useCallback(
    async (payload: Record<string, unknown>) => {
      const from = String(payload.from ?? "");
      const data = (payload.data ?? {}) as { type?: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      if (!from || !data.type) return;
      if (data.type === "bye") {
        peersRef.current.get(from)?.close();
        peersRef.current.delete(from);
        audioElsRef.current.get(from)?.remove();
        audioElsRef.current.delete(from);
        return;
      }
      if (data.type === "hello") {
        if (!micRef.current) return;
        const peer = createPeer(from);
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        void sendSignal(from, { type: "offer", sdp: offer });
        return;
      }
      if (data.type === "offer" && data.sdp) {
        const peer = createPeer(from);
        await peer.setRemoteDescription(data.sdp);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        void sendSignal(from, { type: "answer", sdp: answer });
        return;
      }
      if (data.type === "answer" && data.sdp) {
        const peer = peersRef.current.get(from);
        if (peer) await peer.setRemoteDescription(data.sdp);
        return;
      }
      if (data.type === "ice" && data.candidate) {
        const peer = peersRef.current.get(from);
        if (peer) await peer.addIceCandidate(data.candidate).catch(() => undefined);
      }
    },
    [createPeer, sendSignal],
  );

  useEffect(() => registerRoomListener("voice.signal", (payload) => void handleSignal(payload)), [handleSignal, registerRoomListener]);

  const ownToken = useMemo(
    () => state.tokens.find((token) => token.ownerId === state.me.userId || (token.characterId && token.characterId === state.me.characterId)) ?? null,
    [state.tokens, state.me.characterId, state.me.userId],
  );

  // Proximity voice: attenuate remote voices by token distance unless radio is on.
  useEffect(() => {
    const interval = setInterval(() => {
      const current = stateRef.current;
      const mine: TokenSummary | null =
        current.tokens.find((token) => token.ownerId === current.me.userId || (token.characterId && token.characterId === current.me.characterId)) ?? null;
      for (const [peerId, element] of audioElsRef.current) {
        if (radio || !proximity || !mine) {
          element.volume = 1;
          continue;
        }
        const peerToken = current.tokens.find((token) => token.ownerId === peerId);
        if (!peerToken || peerToken.mapId !== mine.mapId) {
          element.volume = 0.15;
          continue;
        }
        const distance = Math.hypot(peerToken.x - mine.x, peerToken.y - mine.y);
        element.volume = clamp(1 - distance / 10, 0, 1);
      }
    }, 700);
    return () => clearInterval(interval);
  }, [proximity, radio]);

  const stopVoice = useCallback(() => {
    for (const [peerId, peer] of peersRef.current) {
      void sendSignal(peerId, { type: "bye" });
      peer.close();
    }
    peersRef.current.clear();
    for (const element of audioElsRef.current.values()) element.remove();
    audioElsRef.current.clear();
    micRef.current?.getTracks().forEach((track) => track.stop());
    micRef.current = null;
    setVoiceOn(false);
  }, [sendSignal]);

  useEffect(() => () => stopVoice(), [stopVoice]);

  async function startVoice() {
    setVoiceError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      micRef.current = stream;
      setVoiceOn(true);
      for (const member of state.members) {
        if (member.userId === state.me.userId) continue;
        if (!state.online.includes(member.userId)) continue;
        void sendSignal(member.userId, { type: "hello" });
      }
    } catch {
      setVoiceError("Não foi possível acessar o microfone. Verifique as permissões do navegador (voz exige HTTPS ou localhost).");
    }
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    micRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
  }

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    const body = text.trim();
    setText("");
    await onCommand({
      type: "chat.send",
      body,
      channel,
      recipientId: channel === "direct" ? recipient || null : null,
    });
  }

  const onlineMembers = state.members.filter((member) => state.online.includes(member.userId));

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        <button className={`chip text-xs ${channel === "public" ? "chip-active" : ""}`} onClick={() => setChannel("public")}>
          Mesa
        </button>
        {isGm && (
          <button className={`chip text-xs ${channel === "gm" ? "chip-active" : ""}`} onClick={() => setChannel("gm")}>
            Só mestre
          </button>
        )}
        <button className={`chip text-xs ${channel === "direct" ? "chip-active" : ""}`} onClick={() => setChannel("direct")}>
          Sussurro
        </button>
        {channel === "direct" && (
          <select className="select max-w-[140px] py-1 text-xs" value={recipient} onChange={(event) => setRecipient(event.target.value)} aria-label="Destinatário">
            <option value="">Escolher…</option>
            {onlineMembers
              .filter((member) => member.userId !== state.me.userId)
              .map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.displayName}
                </option>
              ))}
          </select>
        )}
      </div>

      <div className="scroll-thin min-h-[120px] flex-1 space-y-1.5 overflow-y-auto rounded-lg border border-[color:var(--color-border)] p-2">
        {state.chat.length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Nenhuma mensagem ainda. Diga um oi para a mesa.</p>}
        {state.chat.map((message) => (
          <p key={message.id} className="text-sm">
            <span className="text-[11px] text-[color:var(--color-ink-soft)]">{formatTime(message.createdAt)}</span>{" "}
            <span className="font-medium">{message.displayName}</span>
            {message.channel === "gm" && <span className="badge ml-1">mestre</span>}
            {message.channel === "direct" && <span className="badge ml-1">sussurro</span>}
            <span className="block whitespace-pre-wrap break-words">{message.body}</span>
          </p>
        ))}
      </div>

      <form className="flex gap-2" onSubmit={send}>
        <input
          className="input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={channel === "gm" ? "Mensagem para o mestre…" : channel === "direct" ? "Sussurro…" : "Mensagem para a mesa…"}
          maxLength={2000}
          aria-label="Mensagem"
        />
        <button className="btn btn-primary" disabled={!text.trim() || (channel === "direct" && !recipient)}>
          Enviar
        </button>
      </form>

      <div className="rounded-lg border border-[color:var(--color-border)] p-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Voz</strong>
          {!voiceOn ? (
            <button className="btn px-2 py-1 text-xs" onClick={() => void startVoice()}>
              Entrar na voz
            </button>
          ) : (
            <>
              <button className={`btn px-2 py-1 text-xs ${muted ? "btn-danger" : ""}`} onClick={toggleMute}>
                {muted ? "🔇 Mudo" : "🎙 Falando"}
              </button>
              <button className="btn px-2 py-1 text-xs" onClick={stopVoice}>
                Sair da voz
              </button>
            </>
          )}
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={proximity} disabled={!voiceOn} onChange={(event) => setProximity(event.target.checked)} />
            Proximidade
          </label>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={radio} disabled={!voiceOn} onChange={(event) => setRadio(event.target.checked)} />
            Rádio (sem atenuação)
          </label>
        </div>
        {voiceOn && (
          <p className="mt-1 text-[11px] text-[color:var(--color-ink-soft)]">
            Conexão direta (WebRTC) com {peersRef.current.size} par(es). Com “Proximidade”, vozes distam conforme a posição dos tokens no mapa.
          </p>
        )}
        {voiceError && <p className="mt-1 text-[11px] text-[color:var(--color-blood)]">{voiceError}</p>}
        {!ownToken && voiceOn && <p className="mt-1 text-[11px] text-[color:var(--color-ink-soft)]">Você não tem token no mapa: a proximidade usa volume padrão.</p>}
      </div>
    </div>
  );
}

/* ------------------------------- dice ------------------------------- */

function DiceTab({
  state,
  onCommand,
  onDiceRollStart,
  onRollSound,
}: {
  state: TableState;
  onCommand: SidePanelProps["onCommand"];
  onDiceRollStart: () => void;
  onRollSound: () => void;
}) {
  const [formula, setFormula] = useState("1d20");
  const [mode, setMode] = useState<"public" | "private" | "gm">("public");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const isGm = state.me.role === "gm";

  async function roll(customFormula?: string) {
    const target = customFormula ?? formula;
    if (!target.trim()) return;
    setBusy(true);
    onDiceRollStart();
    onRollSound();
    try {
      await onCommand({ type: "dice.roll", formula: target, mode: mode === "gm" && !isGm ? "public" : mode, label: label || undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {QUICK_DICE.map((sides) => (
          <button key={sides} className="chip text-xs" disabled={busy} onClick={() => void roll(`1d${sides}`)}>
            d{sides}
          </button>
        ))}
        <button className="chip text-xs" disabled={busy} onClick={() => void roll("2d20kh1")} title="Vantagem">
          2d20 vantagem
        </button>
        <button className="chip text-xs" disabled={busy} onClick={() => void roll("2d20kl1")} title="Desvantagem">
          2d20 desvantagem
        </button>
        <button className="chip text-xs" disabled={busy} onClick={() => void roll("4d6kh3")} title="Geração de atributos">
          4d6kh3
        </button>
      </div>

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void roll();
        }}
      >
        <div>
          <label className="label" htmlFor="formula">
            Fórmula
          </label>
          <input className="input" id="formula" value={formula} onChange={(event) => setFormula(event.target.value)} placeholder="2d6+3 · 4d6kh3 · d20" maxLength={120} />
          <p className="mt-1 text-[11px] text-[color:var(--color-ink-soft)]">Suporta múltiplos termos, modificadores e kh/kl (maior/menor). O resultado é definido no servidor.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="dice-mode">
              Visibilidade
            </label>
            <select className="select" id="dice-mode" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
              <option value="public">Pública</option>
              <option value="private">Privada (só você e o mestre)</option>
              {isGm && <option value="gm">Secreta (só o mestre)</option>}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="dice-label">
              Rótulo
            </label>
            <input className="input" id="dice-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Ataque, dano…" maxLength={120} />
          </div>
        </div>
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? "Rolando…" : "Rolar"}
        </button>
      </form>

      <div>
        <h3 className="label">Histórico</h3>
        <ul className="space-y-1">
          {state.dice.length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Nenhuma rolagem ainda.</p>}
          {state.dice.map((roll) => (
            <li key={roll.id} className="rounded border border-[color:var(--color-border)] px-2 py-1 text-xs">
              <span className="font-medium">{roll.displayName}</span> · {roll.label ? `${roll.label} · ` : ""}
              <span className="font-mono">{roll.formula}</span> = <strong>{roll.result.total}</strong>
              {roll.mode !== "public" && <span className="badge ml-1">{roll.mode === "gm" ? "secreta" : "privada"}</span>}
              <span className="block text-[color:var(--color-ink-soft)]">
                {roll.result.terms
                  .map((term) => `d${term.sides}[${term.rolls.join(", ")}]${term.dropped.length ? ` descarta ${term.dropped.join(", ")}` : ""}`)
                  .join(" + ")}
                {roll.result.modifier ? ` ${roll.result.modifier > 0 ? "+" : "−"} ${Math.abs(roll.result.modifier)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ------------------------------ combat ------------------------------ */

function CombatTab({
  state,
  activeEncounter,
  selectedIds,
  onCommand,
}: {
  state: TableState;
  activeEncounter: EncounterSummary | null;
  selectedIds: string[];
  onCommand: SidePanelProps["onCommand"];
}) {
  const isGm = state.me.role === "gm";
  const canManage = isGm || state.me.permissions.manageCombat;
  const roster = activeEncounter
    ? state.combatants.filter((combatant) => combatant.encounterId === activeEncounter.id).sort((a, b) => b.initiative - a.initiative || a.sortIndex - b.sortIndex)
    : [];
  const activeCombatant = activeEncounter ? roster[activeEncounter.turnIndex] ?? null : null;

  if (!activeEncounter) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-[color:var(--color-ink-soft)]">
          Nenhum encontro ativo. {canManage ? "Inicie um encontro para acompanhar iniciativa, turnos e condições." : "O mestre inicia o combate quando quiser."}
        </p>
        {canManage && (
          <button className="btn btn-primary" onClick={() => void onCommand({ type: "combat.start", name: "Encontro", mapId: state.campaign.activeMapId })}>
            Iniciar combate
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-3 py-2 text-sm">
        <span>
          <strong>Rodada {activeEncounter.round}</strong> · turno {activeEncounter.turnIndex + 1}/{Math.max(1, roster.length)}
          {activeCombatant && <span className="block text-xs">Vez de {activeCombatant.name}</span>}
        </span>
        {canManage && (
          <span className="flex gap-1">
            <button className="btn px-2 py-1 text-xs" onClick={() => void onCommand({ type: "combat.next", encounterId: activeEncounter.id, direction: -1 })}>
              ◀
            </button>
            <button className="btn btn-primary px-2 py-1 text-xs" onClick={() => void onCommand({ type: "combat.next", encounterId: activeEncounter.id, direction: 1 })}>
              Próximo ▶
            </button>
          </span>
        )}
      </div>

      <ul className="space-y-2">
        {roster.map((combatant, index) => (
          <li
            key={combatant.id}
            className={`rounded-lg border px-2 py-2 text-sm ${
              index === activeEncounter.turnIndex ? "border-[color:var(--color-gold)]" : "border-[color:var(--color-border)]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="text-xs text-[color:var(--color-ink-soft)]">#{index + 1}</span> <strong>{combatant.name}</strong>
                <span className="badge ml-1">inic. {combatant.initiative}</span>
                {combatant.ac !== null && <span className="badge ml-1">CA {combatant.ac}</span>}
              </span>
              <span className="text-xs">
                {combatant.hp}/{combatant.maxHp} PV
              </span>
            </div>
            {canManage && (
              <div className="mt-1 flex flex-wrap gap-1">
                <button className="btn px-2 py-0.5 text-xs" onClick={() => void onCommand({ type: "combat.update", combatantId: combatant.id, patch: { hp: combatant.hp - 5 } })}>
                  −5
                </button>
                <button className="btn px-2 py-0.5 text-xs" onClick={() => void onCommand({ type: "combat.update", combatantId: combatant.id, patch: { hp: combatant.hp - 1 } })}>
                  −1
                </button>
                <button className="btn px-2 py-0.5 text-xs" onClick={() => void onCommand({ type: "combat.update", combatantId: combatant.id, patch: { hp: combatant.hp + 1 } })}>
                  +1
                </button>
                <button className="btn px-2 py-0.5 text-xs" onClick={() => void onCommand({ type: "combat.update", combatantId: combatant.id, patch: { hp: combatant.hp + 5 } })}>
                  +5
                </button>
                <button
                  className="btn px-2 py-0.5 text-xs"
                  onClick={() =>
                    void onCommand({
                      type: "combat.update",
                      combatantId: combatant.id,
                      patch: { conditions: [...combatant.conditions, { id: `cond-${Date.now()}`, name: "Sangrando", rounds: 3, icon: "🩸" }] },
                    })
                  }
                >
                  + condição
                </button>
                <button className="btn btn-ghost px-2 py-0.5 text-xs" onClick={() => void onCommand({ type: "combat.remove", combatantId: combatant.id })}>
                  remover
                </button>
              </div>
            )}
            {combatant.conditions.length > 0 && (
              <p className="mt-1 flex flex-wrap gap-1">
                {combatant.conditions.map((condition) => (
                  <span key={condition.id} className="badge">
                    {condition.icon ?? "✦"} {condition.name}
                    {condition.rounds ? ` (${condition.rounds})` : ""}
                  </span>
                ))}
              </p>
            )}
          </li>
        ))}
        {roster.length === 0 && <p className="text-sm text-[color:var(--color-ink-soft)]">Nenhum combatente. Adicione tokens ao encontro.</p>}
      </ul>

      {canManage && (
        <>
          <form
            className="space-y-2 rounded-lg border border-[color:var(--color-border)] p-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const token = state.tokens.find((item) => item.id === selectedIds[0]);
              void onCommand({
                type: "combat.add",
                encounterId: activeEncounter.id,
                tokenId: token?.id ?? null,
                name: String(form.get("name") ?? token?.name ?? "Combatente"),
                initiative: Number(form.get("initiative") ?? 0),
                hp: Number(form.get("hp") ?? 0),
                maxHp: Number(form.get("maxHp") ?? 0),
              });
              event.currentTarget.reset();
            }}
          >
            <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Adicionar combatente</p>
            <div className="grid grid-cols-2 gap-2">
              <input className="input" name="name" placeholder={selectedIds[0] ? "Token selecionado" : "Nome"} maxLength={90} />
              <input className="input" name="initiative" type="number" placeholder="Iniciativa" />
              <input className="input" name="hp" type="number" placeholder="PV" />
              <input className="input" name="maxHp" type="number" placeholder="PV máx." />
            </div>
            <button className="btn w-full">Adicionar ao encontro</button>
          </form>
          <button className="btn btn-danger w-full" onClick={() => void onCommand({ type: "combat.end", encounterId: activeEncounter.id })}>
            Encerrar combate
          </button>
        </>
      )}
    </div>
  );
}

/* ------------------------------- audio ------------------------------ */

function AudioTab({
  state,
  onCommand,
  ensureAudio,
}: {
  state: TableState;
  onCommand: SidePanelProps["onCommand"];
  ensureAudio: SidePanelProps["ensureAudio"];
}) {
  const [ambiance, setAmbiance] = useState<string | null>(state.campaign.settings.audio.ambiance);
  const [localMute, setLocalMute] = useState(false);
  const isGm = state.me.role === "gm";

  function applyAmbiance(name: string | null) {
    const engine = ensureAudio();
    engine.setAmbiance(name);
    setAmbiance(name);
    if (isGm) void onCommand({ type: "settings.update", patch: { audio: { ambiance: name } } });
  }

  function toggleMute() {
    const engine = ensureAudio();
    const next = !localMute;
    setLocalMute(next);
    engine.setMasterVolume(next ? 0 : state.campaign.settings.audio.master);
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-lg border border-[color:var(--color-border)] p-2">
        <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Ambiência (sintetizada no seu navegador)</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {[
            { id: null, label: "Silêncio" },
            { id: "wind", label: "Vento" },
            { id: "rain", label: "Chuva" },
            { id: "storm", label: "Tempestade" },
          ].map((option) => (
            <button key={String(option.id)} className={`chip text-xs ${ambiance === option.id ? "chip-active" : ""}`} onClick={() => applyAmbiance(option.id)}>
              {option.label}
            </button>
          ))}
          <button className={`chip text-xs ${localMute ? "chip-active" : ""}`} onClick={toggleMute}>
            {localMute ? "🔇 Sem som local" : "🔊 Som ligado"}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-[color:var(--color-ink-soft)]">
          Browsers só liberam áudio após um clique — os botões acima já servem como gesto do usuário. Ambiências personalizadas próprias
          ainda não são carregadas de arquivos nesta versão; é possível enviar áudio para a biblioteca e tocar localmente pelo navegador.
        </p>
      </div>

      <div className="rounded-lg border border-[color:var(--color-border)] p-2">
        <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Efeitos espaciais</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {[
            { id: "door", label: "Porta" },
            { id: "gunshot", label: "Tiro" },
            { id: "zombie", label: "Zumbi" },
            { id: "thunder", label: "Trovão" },
            { id: "scream", label: "Grito" },
            { id: "step", label: "Passo" },
          ].map((effect) => (
            <button
              key={effect.id}
              className="chip text-xs"
              onClick={async () => {
                ensureAudio().setListener(null, null);
                await ensureAudio().play(effect.id);
                if (isGm) {
                  const token = state.tokens.find((item) => item.ownerId === state.me.userId);
                  await onCommand({ type: "audio.trigger", sound: effect.id, x: token?.x ?? null, y: token?.y ?? null, mapId: state.campaign.activeMapId });
                }
              }}
            >
              {effect.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-[color:var(--color-ink-soft)]">
          O mestre dispara o efeito para todos os participantes; o volume de cada um é atenuado pela distância do token do mestre (panorama esquerda/direita conforme a posição).
        </p>
      </div>
    </div>
  );
}
