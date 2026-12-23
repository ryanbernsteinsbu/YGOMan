import type { DragEvent } from "react";

const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
let blank: HTMLImageElement | undefined;
/** Loads the invisible picture that takes the place of the browser's own. It has to be there before the first drag. */
export const prepareDrag = () => { if (!blank) { blank = new Image(); blank.src = NOTHING; } };

const LEAST_WIDTH = 90;

/** Shows the card under the mouse while it is dragged. Browsers fade or cut off the picture they make themselves. */
export function carryCard(e: DragEvent<HTMLElement>) {
  const card = e.currentTarget.querySelector("img")?.parentElement;
  if (!card || !blank) return;
  e.dataTransfer.setDragImage(blank, 0, 0);
  const box = card.getBoundingClientRect();
  const width = Math.max(box.width, LEAST_WIDTH);
  const [x, y] = [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height].map((part) => Math.min(1, Math.max(0, part)) * width);
  const copy = card.cloneNode(true) as HTMLElement;
  copy.dataset.carried = "";
  Object.assign(copy.style, { position: "fixed", left: "0", top: "0", margin: "0", width: `${width}px`, zIndex: "100", pointerEvents: "none", boxShadow: "0 0.75rem 1.5rem #0009", opacity: "0.92" });
  const follow = (at: { clientX: number; clientY: number }) => { copy.style.transform = `translate(${at.clientX - x}px, ${at.clientY - (y * 86) / 59}px) rotate(2deg)`; };
  follow(e);
  document.body.append(copy);
  const done = new AbortController();
  const stop = () => { copy.remove(); done.abort(); };
  // Firefox only tells where the mouse is while it is over something.
  window.addEventListener("dragover", follow, { capture: true, signal: done.signal });
  for (const end of ["drop", "dragend"]) window.addEventListener(end, stop, { capture: true, signal: done.signal });
}
