"use client";

import { type CSSProperties, useState } from "react";
import type { Seat } from "@/core/duel-rules";

/** Each face of a die: how it sits on the cube, how the cube turns to show it, and which of the 9 spots have a pip. */
const FACES = [
  { sits: "", turn: [0, 0], pips: [4] },
  { sits: "rotateX(90deg)", turn: [-90, 0], pips: [2, 6] },
  { sits: "rotateY(90deg)", turn: [0, -90], pips: [2, 4, 6] },
  { sits: "rotateY(-90deg)", turn: [0, 90], pips: [0, 2, 6, 8] },
  { sits: "rotateX(-90deg)", turn: [90, 0], pips: [0, 2, 4, 6, 8] },
  { sits: "rotateY(180deg)", turn: [0, 180], pips: [0, 2, 3, 5, 6, 8] },
];

function Die({ value, onEnd }: { value: number; onEnd?: () => void }) {
  const [x, y] = FACES[value - 1].turn;
  return (
    <span className="block size-16 perspective-[24rem]">
      <span className="block size-full rotate-x-[-14deg] rotate-y-[16deg] transform-3d">
        <span className="fx-roll block size-full transform-3d" style={{ "--x": `${x}deg`, "--y": `${y}deg` } as CSSProperties} onAnimationEnd={onEnd}>
          {FACES.map(({ sits, pips }) => (
            <span key={sits} className="absolute inset-0 grid grid-cols-3 grid-rows-3 place-items-center rounded-lg border border-black/25 bg-[#fdfbf6] p-1.5" style={{ transform: `${sits} translateZ(2rem)` }}>
              {Array.from({ length: 9 }, (_, i) => <span key={i} className={`size-3 rounded-full ${pips.includes(i) ? "bg-[#231f28]" : ""}`} />)}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

/** Both players' dice. After the same number they roll again. */
export function DiceRoll({ rolls, names, order, onDone }: { rolls: [number, number][]; names: [string, string]; order: readonly [Seat, Seat]; onDone: () => void }) {
  const [round, setRound] = useState(0);
  const [landed, setLanded] = useState(false);
  const last = round === rolls.length - 1;
  const roll = rolls[round];
  function land() {
    setLanded(true);
    if (last) onDone(); else setTimeout(() => { setRound(round + 1); setLanded(false); }, 900);
  }
  return (
    <div className="grid gap-3">
      <div className="flex justify-center gap-10">
        {order.map((seat, i) => (
          <div key={seat} className={`grid justify-items-center gap-4 pt-3 transition-opacity ${landed && last && roll[seat] < roll[order[1 - i]] ? "opacity-45" : ""}`}>
            <Die key={round} value={roll[seat]} onEnd={i ? land : undefined} />
            <span className="max-w-28 truncate text-sm font-medium">{names[seat]}</span>
          </div>
        ))}
      </div>
      <p role="status" className="sr-only">{landed && order.map((seat) => `${names[seat]} rolled ${roll[seat]}`).join(", ")}</p>
      {landed && !last && <p className="text-sm text-muted">The same number. Rolling again…</p>}
    </div>
  );
}
