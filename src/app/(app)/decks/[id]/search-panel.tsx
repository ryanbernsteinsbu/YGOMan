"use client";

import { Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

const CLOSE_PX = 90; // dragging the top edge down this far closes the sheet

/**
 * Holds the card search: beside the deck on wide screens, and a bottom sheet on narrow ones.
 * The deck above the sheet stays usable, so cards can still be dragged between them.
 */
export function SearchPanel({ open, setOpen, total, message, children }: {
  open: boolean; setOpen: (open: boolean) => void; total: number; message: string | null; children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const dragFrom = useRef<number | null>(null);
  const [pulled, setPulled] = useState(0);
  const close = () => { setPulled(0); setOpen(false); opener.current?.focus(); };

  useEffect(() => {
    // The sheet and not its text box, or phones would cover half of it with the keyboard.
    if (open) sheet.current?.focus({ preventScroll: true });
  }, [open]);

  return (
    <>
      <button
        ref={opener} aria-expanded={open}
        className={`btn-main fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 min-h-12! rounded-full! px-6! shadow-lg lg:hidden ${open ? "invisible" : ""}`}
        onClick={() => setOpen(true)}
      >
        <Plus />Add cards
      </button>
      <div
        ref={sheet} tabIndex={-1}
        className={`panel flex flex-col outline-none max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:h-[78dvh] max-lg:rounded-b-none max-lg:pb-[env(safe-area-inset-bottom)] max-lg:shadow-[0_-8px_30px_rgb(0_0_0/0.25)] lg:sticky lg:top-3 lg:max-h-[calc(100dvh-1.5rem)] ${pulled ? "" : "max-lg:transition-[translate,visibility] max-lg:duration-200 motion-reduce:transition-none"} ${open ? "" : "max-lg:invisible max-lg:translate-y-full"}`}
        style={pulled ? { translate: `0 ${pulled}px` } : undefined}
        onKeyDown={(e) => { if (e.key === "Escape" && open) close(); }}
      >
        <div
          className="relative flex touch-none items-center justify-between border-b border-line px-3 pt-4 pb-2 text-sm select-none lg:hidden"
          onPointerDown={(e) => {
            if ((e.target as Element).closest("button")) return;
            dragFrom.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => { if (dragFrom.current !== null) setPulled(Math.max(0, e.clientY - dragFrom.current)); }}
          onPointerUp={() => { dragFrom.current = null; if (pulled > CLOSE_PX) close(); else setPulled(0); }}
          onPointerCancel={() => { dragFrom.current = null; setPulled(0); }}
        >
          <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-muted/50" />
          <p><b>Add cards</b> <span className="text-muted">{total} so far</span></p>
          <button className="btn" onClick={close}><X />Close</button>
        </div>
        {message && <p className="px-3 pt-2 text-sm text-danger lg:hidden">{message}</p>}
        {children}
      </div>
    </>
  );
}
