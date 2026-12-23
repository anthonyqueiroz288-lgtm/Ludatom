/**
 * Procedural audio engine (Web Audio).
 * All ambiences and effects are synthesised — no external audio files, no
 * licensing issues, and small bundle size. Sounds are panned and attenuated
 * relative to the listener's token position on the tactical map.
 */
export interface PlayOptions {
  x?: number | null;
  y?: number | null;
  spatial?: boolean;
}

export interface AudioEngine {
  play(sound: string, options?: PlayOptions): Promise<void>;
  setMasterVolume(volume: number): void;
  setListener(x: number | null, y: number | null): void;
  setAmbiance(name: string | null): void;
  dispose(): void;
}

type AmbianceName = "wind" | "rain" | "storm" | null;

export function createAudioEngine(): AudioEngine {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let ambianceNodes: AudioNode[] = [];
  let currentAmbiance: AmbianceName = null;
  let masterVolume = 0.6;
  const listener: { x: number | null; y: number | null } = { x: null, y: null };

  function ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        context = new Ctor();
      } catch {
        return null;
      }
      master = context.createGain();
      master.gain.value = masterVolume;
      master.connect(context.destination);
    }
    if (context.state === "suspended") void context.resume();
    return context;
  }

  function noiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** Returns the input node for a sound and the output node that reaches the master bus. */
  function spatialChain(ctx: AudioContext, options: PlayOptions): { input: AudioNode; output: AudioNode } {
    const hasPosition = options.spatial && options.x !== null && options.x !== undefined && options.y !== null && options.y !== undefined;
    if (hasPosition && listener.x !== null && listener.y !== null) {
      const dx = (options.x as number) - listener.x;
      const dy = (options.y as number) - listener.y;
      const distance = Math.hypot(dx, dy);
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.05, 1 / (1 + distance / 6));
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, dx / 12));
      gain.connect(panner);
      return { input: gain, output: panner };
    }
    const gain = ctx.createGain();
    return { input: gain, output: gain };
  }

  async function play(sound: string, options: PlayOptions = {}): Promise<void> {
    const ctx = ensureContext();
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const chain = spatialChain(ctx, options);
    const destination = chain.input;

    switch (sound) {
      case "dice": {
        for (let hit = 0; hit < 3; hit += 1) {
          const source = ctx.createBufferSource();
          source.buffer = noiseBuffer(ctx, 0.12);
          const filter = ctx.createBiquadFilter();
          filter.type = "bandpass";
          filter.frequency.value = 1800 + hit * 500;
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, now + hit * 0.09);
          gain.gain.exponentialRampToValueAtTime(0.35, now + hit * 0.09 + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + hit * 0.09 + 0.11);
          source.connect(filter).connect(gain).connect(destination);
          source.start(now + hit * 0.09);
          source.stop(now + hit * 0.09 + 0.13);
        }
        break;
      }
      case "door": {
        const oscillator = ctx.createOscillator();
        oscillator.type = "triangle";
        oscillator.frequency.setValueAtTime(120, now);
        oscillator.frequency.exponentialRampToValueAtTime(55, now + 0.35);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.5, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
        oscillator.connect(gain).connect(destination);
        oscillator.start(now);
        oscillator.stop(now + 0.42);
        break;
      }
      case "gunshot": {
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer(ctx, 0.25);
        const filter = ctx.createBiquadFilter();
        filter.type = "highpass";
        filter.frequency.value = 400;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.9, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
        source.connect(filter).connect(gain).connect(destination);
        source.start(now);
        break;
      }
      case "scream":
      case "scare": {
        const oscillator = ctx.createOscillator();
        oscillator.type = "sawtooth";
        oscillator.frequency.setValueAtTime(700, now);
        oscillator.frequency.exponentialRampToValueAtTime(280, now + 1.1);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.32, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 1600;
        oscillator.connect(filter).connect(gain).connect(destination);
        oscillator.start(now);
        oscillator.stop(now + 1.25);
        break;
      }
      case "zombie": {
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer(ctx, 1.1);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(320, now);
        filter.frequency.linearRampToValueAtTime(140, now + 1);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.4, now + 0.15);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
        source.connect(filter).connect(gain).connect(destination);
        source.start(now);
        break;
      }
      case "thunder": {
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer(ctx, 2.4);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(400, now);
        filter.frequency.exponentialRampToValueAtTime(60, now + 2.2);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.6, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
        source.connect(filter).connect(gain).connect(destination);
        source.start(now);
        break;
      }
      case "step": {
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer(ctx, 0.08);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 500;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        source.connect(filter).connect(gain).connect(destination);
        source.start(now);
        break;
      }
      case "wind":
      case "rain": {
        startAmbianceLoop(ctx, destination, sound);
        break;
      }
      default: {
        const oscillator = ctx.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.value = 440;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
        oscillator.connect(gain).connect(destination);
        oscillator.start(now);
        oscillator.stop(now + 0.32);
      }
    }
    chain.output.connect(master);
  }

  function startAmbianceLoop(ctx: AudioContext, destination: AudioNode, kind: "wind" | "rain"): void {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, 3);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = kind === "wind" ? "lowpass" : "bandpass";
    filter.frequency.value = kind === "wind" ? 420 : 1100;
    const gain = ctx.createGain();
    gain.gain.value = kind === "wind" ? 0.18 : 0.12;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.12;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = kind === "wind" ? 0.08 : 0.04;
    lfo.connect(lfoGain).connect(gain.gain);
    source.connect(filter).connect(gain).connect(destination);
    source.start();
    lfo.start();
    ambianceNodes.push(source, lfo, gain);
  }

  function setAmbiance(name: string | null): void {
    const normalized: AmbianceName = name === "wind" || name === "rain" || name === "storm" ? name : null;
    if (normalized === currentAmbiance) return;
    currentAmbiance = normalized;
    for (const node of ambianceNodes) {
      try {
        if ("stop" in node) (node as OscillatorNode | AudioBufferSourceNode).stop();
        node.disconnect();
      } catch {
        // already stopped
      }
    }
    ambianceNodes = [];
    if (!normalized) return;
    const ctx = ensureContext();
    if (!ctx || !master) return;
    if (normalized === "storm") {
      startAmbianceLoop(ctx, master, "wind");
      startAmbianceLoop(ctx, master, "rain");
    } else {
      startAmbianceLoop(ctx, master, normalized);
    }
  }

  return {
    play,
    setMasterVolume(volume: number) {
      masterVolume = Math.max(0, Math.min(1, volume));
      if (master) master.gain.value = masterVolume;
    },
    setListener(x, y) {
      listener.x = x;
      listener.y = y;
    },
    setAmbiance,
    dispose() {
      for (const node of ambianceNodes) {
        try {
          if ("stop" in node) (node as OscillatorNode | AudioBufferSourceNode).stop();
          node.disconnect();
        } catch {
          // ignore
        }
      }
      ambianceNodes = [];
      currentAmbiance = null;
      if (context) void context.close();
      context = null;
      master = null;
    },
  };
}
