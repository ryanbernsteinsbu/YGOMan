"use client";

import { Move } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, useLayoutEffect, useRef } from "react";

/** How far each kind of window was dragged. The next one of its kind opens where the last one was left. */
const moved = new Map<string, { x: number; y: number }>();
let front = 60; // above cards on their way
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] };

/** What a window is dragged by with the keyboard. With a mouse or finger, the whole top edge works. */
export const Grip = () => <button type="button" data-grip className="chip cursor-grab px-1.5!" title="Drag to move. Double-click to put it back in the middle." aria-label="Move this window with the arrow keys"><Move /></button>;

/**
 * A window over the table. It opens in the middle of the screen, and is dragged by its header, or by any empty part of it if it
 * has none. The one touched last lies in front.
 */
export function Floating({ kind, label, role, place = "fixed inset-0 m-auto h-fit w-fit max-w-[calc(100vw-1rem)]", className = "", children }: {
  kind: string; label: string; role?: "status"; className?: string; children: ReactNode;
  /** Where it opens, if that isn't the middle. */
  place?: string;
}) {
  const box = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const put = (x: number, y: number) => {
    const el = box.current;
    if (!el) return;
    const old = moved.get(kind) ?? { x: 0, y: 0 };
    el.style.translate = `${old.x}px ${old.y}px`;
    const { left, top, width, height } = el.getBoundingClientRect();
    const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
    // It always stays on the screen as a whole, because the next question opens in the same place.
    const now = { x: old.x + clamp(x - old.x, -left, window.innerWidth - width - left), y: old.y + clamp(y - old.y, -top, window.innerHeight - height - top) };
    moved.set(kind, now);
    el.style.translate = `${now.x}px ${now.y}px`;
  };
  const by = (x: number, y: number) => { const { x: a, y: b } = moved.get(kind) ?? { x: 0, y: 0 }; put(a + x, b + y); };
  const raise = () => { if (box.current) box.current.style.zIndex = String(++front); };
  useLayoutEffect(raise, []);
  useLayoutEffect(() => by(0, 0)); // also when it changed its size
  const handle = (target: Element) => {
    if (target.closest("button:not([data-grip]), input, select, a, label")) return false;
    return !box.current!.querySelector("header") || target.closest("header") !== null;
  };
  return (
    <section
      ref={box} aria-label={label} role={role} className={`${place} ${className} [&_header]:cursor-grab [&_header]:touch-none [&_header]:select-none`}
      onPointerDown={(e: PointerEvent<HTMLElement>) => {
        raise();
        if (e.button !== 0 || !handle(e.target as Element)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY };
      }}
      onMouseDown={(e) => { if (drag.current) e.preventDefault(); }} // or the text of the page gets selected
      onPointerMove={(e) => { if (!drag.current) return; by(e.clientX - drag.current.x, e.clientY - drag.current.y); drag.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={(e: MouseEvent<HTMLElement>) => {
        const at = document.elementFromPoint(e.clientX, e.clientY); // the event itself names the whole window, which holds the pointer
        if (at && box.current?.contains(at) && handle(at)) put(0, 0);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => { const step = ARROWS[e.key]; if (step && (e.target as Element).closest("[data-grip]")) { e.preventDefault(); by(...step); } }}
    >
      {children}
    </section>
  );
}
