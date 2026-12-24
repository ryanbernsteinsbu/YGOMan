"use client";

import { Pause, Play, SkipBack, SkipForward, StepBack, StepForward } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Table } from "@/app/duel/[token]/table";
import { CopyLink } from "@/components/copy-link";
import type { Cards } from "@/core/deck-rules";
import type { Seat, TableView } from "@/core/duel-rules";
import { framesOf, type Step } from "@/core/replay-rules";
import type { DuelBoard } from "@/games/types";

const STEP_MS = 1300;
const DICE_MS = 3500; // the first move waits until the dice have landed
const nothing = async () => false;

/** Plays a finished game on the same table it was played on. */
export function Replay({ path, first, steps, cards, board, formats, names, seat, guest, save }: {
  path: string; first: TableView; steps: Step[]; cards: Cards; board: DuelBoard; formats: string[]; names: string[]; seat: Seat; guest: boolean; save: ReactNode;
}) {
  const { frames, log } = useMemo(() => framesOf(first, steps), [first, steps]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** After a jump, only what happens from there on is animated. */
  const [since, setSince] = useState(first.start);
  const last = frames.length - 1;
  const { table, lines } = frames[at];

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => { setAt(at + 1); if (at + 1 >= last) setPlaying(false); }, at === 0 && first.rolls ? DICE_MS : STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, at, last, first.rolls]);

  function jump(to: number) {
    setPlaying(false);
    setAt(to);
    if (to !== at + 1) setSince(log[frames[to].lines - 1]?.n ?? first.start);
  }
  function toggle() {
    if (at === last) jump(0);
    setPlaying(!playing);
  }

  const duel = useMemo(() => ({
    cards, log: log.slice(0, lines),
    view: {
      key: "", version: 0, status: "over" as const, seats: [], invited: [], isHost: false, automatic: false, respond: "auto" as const, solo: false, format: null, formats, deck: null, replay: null, watch: null, table: null,
      players: names.map((name) => ({ name, wins: 0, ready: false, hasDeck: true, online: true })),
    },
  }), [cards, log, lines, formats, names]);
  const button = (label: string, icon: ReactNode, to: number) => <button className="btn min-h-9! px-2.5!" title={label} aria-label={label} disabled={to < 0 || to > last || to === at} onClick={() => jump(to)}>{icon}</button>;

  return (
    <Table
      duel={duel} table={table} board={board} tokens={[]} status={null} act={nothing} guest={guest}
      playback={{
        seat, since,
        controls: (
          <div role="group" aria-label="Replay" className="flex w-full max-w-2xl flex-wrap items-center justify-center gap-1 px-2">
            {button("To the start", <SkipBack />, 0)}
            {button("One step back", <StepBack />, at - 1)}
            <button className="btn-main min-h-9!" disabled={!last} onClick={toggle}>{playing ? <Pause /> : <Play />}{playing ? "Pause" : "Play"}</button>
            {button("One step forward", <StepForward />, at + 1)}
            {button("To the end", <SkipForward />, last)}
            <input type="range" aria-label="Step" aria-valuetext={`Step ${at} of ${last}, turn ${table.turn}`} min={0} max={last} value={at} onChange={(e) => jump(Number(e.target.value))} className="min-w-32 flex-1 accent-accent" />
            <span className="text-sm text-muted tabular-nums">Turn {table.turn} · {at}/{last}</span>
          </div>
        ),
        actions: <div className="grid gap-2"><div className="flex flex-wrap gap-2">{save}<CopyLink path={path} /></div><p className="text-sm text-muted">Anyone with the link can watch. Both hands are open.</p></div>,
      }}
    />
  );
}
