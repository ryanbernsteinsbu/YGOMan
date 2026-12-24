"use client";

import { type CSSProperties, type ReactNode, useRef, useState } from "react";

/** The part of the space it takes. Kept from deck to deck; loading the page again starts with all of it. */
let kept = 1;
const LEAST_PX = 560;

/** The zones of a deck. Dragging either side makes them narrower, in the middle of the same space, so smaller cards show more of the deck at once. */
export function DeckWindow({ children }: { children: ReactNode }) {
  const space = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(kept);
  const from = useRef<{ x: number; size: number } | null>(null);
  const resize = (to: number) => { kept = Math.min(1, Math.max(to, LEAST_PX / space.current!.clientWidth)); setSize(kept); };
  return (
    <div ref={space}>
      <div
        className="relative mx-auto min-w-[min(100%,35rem)] max-lg:w-full!"
        style={{ width: `${size * 100}%`, ...(size < 1 && { "--least-card": "3rem" }) } as CSSProperties}
      >
        {children}
        {([["left", -1], ["right", 1]] as const).map(([side, out]) => (
          <div
            key={side} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={`Deck width, ${side} side`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(size * 100)}
            title="Drag to resize. Double-click for the full width."
            className={`group/side absolute inset-y-0 w-4 cursor-col-resize touch-none select-none max-lg:hidden ${side === "left" ? "-left-4" : "-right-4"}`}
            onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, size }; }}
            // Both sides move, so the width changes twice as much as this one does.
            onPointerMove={(e) => { if (from.current) resize(from.current.size + (2 * out * (e.clientX - from.current.x)) / space.current!.clientWidth); }}
            onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
            onDoubleClick={() => resize(1)}
            onKeyDown={(e) => { const way = e.key === "ArrowRight" ? out : e.key === "ArrowLeft" ? -out : 0; if (way) { e.preventDefault(); resize(size + way * 0.05); } }}
          >
            <span className="sticky top-[50dvh] mx-auto block h-14 w-1.5 rounded-full bg-muted/50 group-hover/side:bg-accent group-active/side:bg-accent" />
          </div>
        ))}
      </div>
    </div>
  );
}
