"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Seat, TableView } from "@/core/duel-rules";
import { flightsBetween } from "./flights";
import { BACK } from "./tiles";

const MOVE_MS = 420, GAP_MS = 50;
const MOST = 14; // both starting hands; more than that is a jump, not a move

interface Spot { x: number; y: number; width: number; el: HTMLElement }

/** The middle of every card and pile on the table and how wide its card is. Unlike getBoundingClientRect, this ignores running animations. */
function measure(root: HTMLElement) {
  const spots = new Map<string, Spot>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-uid], [data-pile]")) {
    let [x, y, at] = [el.offsetWidth / 2, el.offsetHeight / 2, el as Element | null];
    while (at instanceof HTMLElement && at !== root) { x += at.offsetLeft; y += at.offsetTop; at = at.offsetParent; }
    if (!at) continue; // in a window above the table
    spots.set(el.dataset.pile ?? el.dataset.uid!, { x, y, width: (el.firstElementChild as HTMLElement | null)?.offsetWidth || el.offsetWidth, el });
  }
  return spots;
}

/** Lets cards travel to their new place after each change of the table. `layer` holds the ones that end up inside a pile. */
export function useFlights(root: RefObject<HTMLElement | null>, layer: RefObject<HTMLElement | null>, table: TableView, me: Seat) {
  const last = useRef<{ zones: TableView["zones"]; me: Seat; size: string; spots: Map<string, Spot> } | null>(null);
  const running = useRef<Animation[]>([]);
  const { zones } = table;
  useLayoutEffect(() => {
    if (!root.current || !layer.current) return;
    for (const a of running.current) a.cancel();
    running.current = [];
    const old = last.current;
    const now = last.current = { zones, me, size: `${window.innerWidth}x${window.innerHeight}`, spots: measure(root.current) };
    if (!old || old.zones === zones || old.me !== me || old.size !== now.size || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    /** A card's own spot, or that of the card it lies under, or its pile. */
    const spotOf = (side: typeof now, uid: number, key: string) => side.spots.get(String(uid)) ?? side.spots.get(String(side.zones[key]?.cards[0]?.uid)) ?? side.spots.get(key);
    const fly = (el: HTMLElement, from: Spot, to: Spot, delay: number) => {
      const start = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width})`;
      const animation = el.animate([{ transform: start, zIndex: 50 }, { transform: "none", zIndex: 50 }], { duration: MOVE_MS, delay, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "backwards" });
      running.current.push(animation);
      return animation;
    };
    const flights = flightsBetween(old.zones, zones);
    if (flights.length > MOST) return;
    flights.forEach(({ uid, id, from, to }, i) => {
      const [start, end] = [spotOf(old, uid, from), spotOf(now, uid, to)];
      if (!start || !end) return;
      if (end.el.dataset.uid === String(uid)) {
        for (const a of end.el.closest(".fx-deal")?.getAnimations() ?? []) a.cancel(); // it comes from somewhere now
        fly(end.el, start, end, i * GAP_MS);
        return;
      }
      const card = id === null ? document.createElement("span") : new Image();
      if (card instanceof HTMLImageElement) { card.src = `/api/cards/${id}/image?size=thumb`; card.className = "block aspect-[59/86] rounded-[4%] object-cover shadow-lg"; } else card.className = BACK;
      Object.assign(card.style, { position: "absolute", width: `${end.width}px`, left: `${end.x - end.width / 2}px`, top: `${end.y - (end.width * 86) / 59 / 2}px` });
      layer.current!.append(card);
      const animation = fly(card, start, end, i * GAP_MS);
      animation.onfinish = animation.oncancel = () => card.remove();
    });
    // The rest of a hand moves up.
    for (const [key, spot] of now.spots) {
      const before = old.spots.get(key);
      if (before && spot.el.closest("li") && Math.abs(before.x - spot.x) > 1 && !flights.some((f) => String(f.uid) === key)) fly(spot.el, { ...before, width: spot.width }, spot, 0);
    }
  }, [root, layer, zones, me]);
}
