"use client";

import { useEffect, useRef } from "react";
import type { Effect, SeenEntry } from "@/core/duel-rules";

// Short sounds made on the spot, except the one for drawing.
type Audio = BaseAudioContext;

function tone(audio: Audio, start: number, length: number, pitch: number, volume: number, type: OscillatorType = "sine", end = pitch) {
  const at = audio.currentTime + start;
  const [osc, gain] = [audio.createOscillator(), audio.createGain()];
  osc.type = type;
  osc.frequency.setValueAtTime(pitch, at);
  osc.frequency.exponentialRampToValueAtTime(end, at + length);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(at);
  osc.stop(at + length);
}

/** Air or paper: noise between two pitches that swells for part of its length and then fades. */
function air(audio: Audio, start: number, length: number, low: number, high: number, volume: number, swell = 0.2) {
  const at = audio.currentTime + start;
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / data.length;
    data[i] = (Math.random() * 2 - 1) * (t < swell ? t / swell : ((1 - t) / (1 - swell)) ** 2);
  }
  const source = new AudioBufferSourceNode(audio, { buffer });
  source.connect(new BiquadFilterNode(audio, { type: "highpass", frequency: low })).connect(new BiquadFilterNode(audio, { type: "lowpass", frequency: high, Q: 0.3 }))
    .connect(new GainNode(audio, { gain: volume })).connect(audio.destination);
  source.start(at);
}

/** "Air Blow" by Scratchonix, from pixabay.com/sound-effects/film-special-effects-air-blow-380645 (Pixabay Content License). */
const DRAW_FILE = "/sounds/draw.mp3";
const DRAW_SILENCE = 0.1; // seconds before it can be heard

/** Targets are silent. */
export const SOUNDS: Partial<Record<Effect["do"] | "asked", (audio: Audio) => void>> = {
  shuffle: (a) => { for (let i = 0; i < 7; i++) air(a, i * 0.07, 0.1, 350, 1300 + (i % 3) * 200, 0.22, 0.35); },
  effect: (a) => { [523, 784, 1047, 1568].forEach((pitch, i) => tone(a, i * 0.07, 0.45, pitch, 0.13, "triangle")); },
  activate: (a) => { air(a, 0, 0.35, 500, 3000, 0.12, 0.6); tone(a, 0.12, 0.6, 392, 0.12, "triangle", 784); tone(a, 0.3, 0.6, 1175, 0.09); },
  attack: (a) => { air(a, 0, 0.25, 200, 1000, 0.2); tone(a, 0.18, 0.3, 160, 0.14, "triangle", 45); },
  thinking: (a) => { tone(a, 0, 0.22, 330, 0.2); tone(a, 0.2, 0.35, 262, 0.2); },
  asked: (a) => { tone(a, 0, 0.18, 784, 0.14, "triangle"); tone(a, 0.14, 0.4, 1175, 0.12, "triangle"); },
  ok: (a) => { tone(a, 0, 0.14, 659, 0.18); tone(a, 0.12, 0.3, 988, 0.18); },
};

/**
 * Plays what the new lines of the log sound like. Lines up to `since` and from before the page opened stay silent.
 * `turnOf` says whose decision an automatic duel waits for, so it can call a player back who had to wait.
 */
export function useSounds(log: SeenEntry[], muted: boolean, since: number, turnOf: "me" | "other" | null = null) {
  const audio = useRef<AudioContext>(null);
  const drawing = useRef<AudioBuffer>(null);
  const last = useRef(log.at(-1)?.n ?? 0);
  useEffect(() => {
    // Browsers only allow sound after a click or a key.
    const wake = () => {
      if (!audio.current) {
        const context = audio.current = new AudioContext();
        void fetch(DRAW_FILE).then(async (res) => { drawing.current = await context.decodeAudioData(await res.arrayBuffer()); }).catch(console.warn);
      }
      void audio.current.resume();
    };
    const events = ["click", "keydown"] as const;
    for (const e of events) window.addEventListener(e, wake, true);
    return () => { for (const e of events) window.removeEventListener(e, wake, true); void audio.current?.close(); audio.current = null; };
  }, []);
  useEffect(() => {
    const fresh = new Set(log.flatMap((entry) => (entry.n > Math.max(last.current, since) && entry.effect ? [entry.effect.do] : [])));
    last.current = log.at(-1)?.n ?? 0; // lower than before when a replay goes back
    if (!muted && audio.current?.state === "running") for (const sound of fresh) {
      SOUNDS[sound]?.(audio.current);
      if (sound !== "draw" || !drawing.current) continue;
      const source = new AudioBufferSourceNode(audio.current, { buffer: drawing.current });
      source.connect(new GainNode(audio.current, { gain: 0.35 })).connect(audio.current.destination);
      source.start(0, DRAW_SILENCE);
    }
  }, [log, muted, since]);
  const waited = useRef(false);
  useEffect(() => {
    if (turnOf === "me" && waited.current && !muted && audio.current?.state === "running") SOUNDS.asked!(audio.current);
    waited.current = turnOf === "other";
  }, [turnOf, muted]);
}
