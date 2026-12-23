"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

export interface Item { label: string; run: () => void; main?: boolean; pressed?: boolean }
export interface Group { name?: string; items: Item[] }

/** A small window by whatever was clicked, or at the bottom on phones. Clicking elsewhere or Escape closes it. */
export function Popup({ at, title, onClose, children }: { at: DOMRect; title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    el.showPopover();
    if (window.innerWidth < 640) return;
    const [gap, edge] = [6, 8];
    const { width, height } = el.getBoundingClientRect();
    const right = at.right + gap + width + edge <= window.innerWidth;
    el.style.left = `${Math.max(edge, right ? at.right + gap : at.left - gap - width)}px`;
    el.style.top = `${Math.max(edge, Math.min(at.top, window.innerHeight - height - edge))}px`;
  }, [at]);
  return (
    <div
      ref={box} popover="auto" role="dialog" aria-label={title}
      className="inset-auto m-0 max-h-[calc(100dvh-1rem)] w-64 overflow-y-auto rounded-xl border border-line bg-panel p-3 text-sm text-ink shadow-2xl max-sm:inset-x-2 max-sm:bottom-2 max-sm:max-h-[75dvh] max-sm:w-auto"
      onToggle={(e) => { if (e.newState === "closed") onClose(); }}
    >
      <h2 className="mb-2 font-semibold">{title}</h2>
      {children}
    </div>
  );
}

export function Menu({ groups, done }: { groups: Group[]; done: () => void }) {
  return groups.filter((g) => g.items.length > 0).map((g, i) => (
    <div key={i} className="mt-2 first:mt-0">
      {g.name && <h3 className="mb-1 text-xs text-muted">{g.name}</h3>}
      <div className={g.name ? "flex flex-wrap gap-1" : "grid gap-1"}>
        {g.items.map((item) => (
          <button key={item.label} type="button" aria-pressed={item.pressed} className={g.name ? "chip" : `btn min-h-9! justify-start! text-left aria-pressed:border-accent aria-pressed:bg-accent/15 ${item.main ? "border-accent!" : ""}`} onClick={() => { done(); item.run(); }}>{item.label}</button>
        ))}
      </div>
    </div>
  ));
}

/** Asks for a number of cards and then what to do with them. */
export function Amount({ max, actions, done }: { max: number; actions: { label: string; run: (n: number) => void }[]; done: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="mt-3 border-t border-line pt-2">
      <label className="flex items-center gap-2 text-xs text-muted">How many<input ref={input} type="number" min={1} max={max} defaultValue={1} inputMode="numeric" className="field min-h-8! w-20 text-ink" /></label>
      <div className="mt-2 flex flex-wrap gap-1">
        {actions.map((a) => <button key={a.label} type="button" className="chip" onClick={() => { const n = Math.max(1, Math.min(max, Math.trunc(input.current!.valueAsNumber) || 1)); done(); a.run(n); }}>{a.label}</button>)}
      </div>
    </div>
  );
}

const number = (form: FormData, name: string) => { const text = String(form.get(name) ?? "").trim(); return text === "" ? null : Math.max(-1, Math.min(99_999, Math.trunc(Number(text)) || 0)); };

export function StatsForm({ stats, values, done, onSave }: { stats: { id: string; name: string }[]; values: (number | null)[]; done: () => void; onSave: (stats: (number | null)[]) => void }) {
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const form = new FormData(e.currentTarget); done(); onSave(stats.map((s) => number(form, s.id))); }}>
      <div className="grid grid-cols-2 gap-2">{stats.map((s, i) => <label key={s.id} className="label">{s.name}<input type="number" name={s.id} defaultValue={values[i] ?? ""} className="field w-full" /></label>)}</div>
      <div className="flex gap-2"><button className="btn-main">Save</button><button type="button" className="btn" onClick={() => { done(); onSave(stats.map(() => null)); }}>Reset</button></div>
    </form>
  );
}

export function TokenForm({ tokens, board, onPut }: { tokens: { id: number; name: string }[]; board: { stats: { id: string; name: string }[]; positions: [string, string] }; onPut: (token: { id: number; turned: boolean; stats: (number | null)[]; theirs: boolean }) => void }) {
  if (!tokens.length) return <p className="text-muted">There are no tokens in the card list.</p>;
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => { e.preventDefault(); const form = new FormData(e.currentTarget); onPut({ id: Number(form.get("token")), turned: form.get("turned") === "1", theirs: form.get("side") === "1", stats: board.stats.map((s) => number(form, s.id)) }); }}
    >
      <label className="label">Token<select name="token" className="field w-full">{tokens.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-2">{board.stats.map((s) => <label key={s.id} className="label">{s.name}<input type="number" name={s.id} defaultValue={0} min={0} className="field w-full" /></label>)}</div>
      <label className="label">Position<select name="turned" className="field w-full">{board.positions.map((p, i) => <option key={p} value={i}>{p}</option>)}</select></label>
      <label className="label">Side<select name="side" className="field w-full"><option value="0">Yours</option><option value="1">Your opponent&apos;s</option></select></label>
      <button className="btn-main">Put into play</button>
    </form>
  );
}
