"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { DeckCard } from "@/core/deck-rules";

export interface Hover { card: DeckCard; at: DOMRect; beside: boolean }
export type HoverControl = ReturnType<typeof useHover>["control"];
const LEAVE_MS = 200; // time to get from the card into the window

/** Which card's hover window is open. It stays open while the mouse is on the card or in the window. */
export function useHover() {
  const [hover, setHover] = useState<Hover | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const control = useMemo(() => {
    const keep = () => clearTimeout(timer.current);
    return {
      keep,
      show: (next: Hover) => { keep(); setHover(next); },
      leave: () => { keep(); timer.current = setTimeout(() => setHover(null), LEAVE_MS); },
      close: () => { keep(); setHover(null); },
    };
  }, []);
  return { hover, control };
}

/** Mouse only: touch has no hover, so it opens the details instead. */
export const hoverProps = (card: DeckCard, control: HoverControl, beside = false) => ({
  onPointerEnter: (e: PointerEvent<HTMLElement>) => { if (e.pointerType === "mouse") control.show({ card, beside, at: e.currentTarget.getBoundingClientRect() }); },
  onPointerLeave: control.leave,
});
