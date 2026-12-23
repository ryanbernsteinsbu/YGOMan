import { useMemo } from "react";
import { type Cards, countTraits } from "@/core/deck-rules";
import type { DeckSettings } from "@/games/types";

/** How cards divide over one trait, such as archetypes: one bar cut into slices as wide as their share, and a list. */
export function TraitChart({ trait, ids, cards }: { trait: DeckSettings["traits"][number]; ids: number[]; cards: Cards }) {
  const { of, values } = useMemo(() => countTraits(ids, cards, trait.id), [ids, cards, trait.id]);
  const color = (v: (typeof values)[number]) => trait.colors?.[v.name] ?? `var(--series-${v.slot! + 1})`;
  const number = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
  const share = (n: number) => `${Math.round((n / of) * 100)}%`;
  const big = values.filter((v) => v.slot !== null);
  const rest = values.filter((v) => v.slot === null);
  const total = values.reduce((n, v) => n + v.count, 0);
  const slices = [
    ...big.map((v) => ({ name: v.name, count: v.count, color: color(v), text: `${share(v.count)} · ${number(v.count)}` })),
    ...(rest.length ? [{ name: `${rest.length} more`, count: rest.reduce((n, v) => n + v.count, 0), color: "var(--muted)", text: "Listed below" }] : []),
  ];
  const row = (v: (typeof values)[number], mark: boolean) => (
    <li key={v.name} className="flex items-center gap-2">
      {mark && <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: color(v) }} />}
      <span className="min-w-0 truncate" title={v.name}>{v.name}</span>
      <span className="ml-auto shrink-0 text-muted tabular-nums"><b className="text-ink">{share(v.count)}</b> · {v.count}</span>
    </li>
  );
  return (
    <section aria-label={trait.name} className="panel min-h-44 min-w-0 p-3 text-sm">
      <h2 className="font-semibold">{trait.name} <span className="font-normal text-muted">of {of} {trait.of}</span></h2>
      {values.length ? (
        <>
          <ul aria-hidden className="mt-2 flex h-7 gap-0.5">
            {slices.map((s, i) => (
              <li key={s.name} data-slice={s.name} className="group relative min-w-px basis-0" style={{ flexGrow: s.count }}>
                <span className={`block h-full group-hover:brightness-125 ${i === 0 ? "rounded-l" : ""} ${i === slices.length - 1 && total >= of ? "rounded-r" : ""}`} style={{ background: s.color }} />
                <span className={`pointer-events-none absolute bottom-full z-20 mb-1 hidden rounded-lg border border-line bg-panel px-2.5 py-1.5 whitespace-nowrap shadow-xl group-hover:block ${slices.slice(0, i).reduce((n, x) => n + x.count, s.count / 2) < Math.max(of, total) / 2 ? "left-0" : "right-0"}`}>
                  <b className="tabular-nums">{s.text}</b><span className="block text-muted">{s.name}</span>
                </span>
              </li>
            ))}
            {/* What's left over is cards with none. Cards with several can make the slices add up to more than all cards. */}
            {total < of && <li title={`At least ${number(of - total)} without one`} className="basis-0 rounded-r border border-line" style={{ flexGrow: of - total }} />}
          </ul>
          <ul className="mt-2 grid gap-x-5 gap-y-0.5 sm:grid-cols-2">{big.map((v) => row(v, true))}</ul>
          {rest.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer text-muted">{rest.length} more</summary>
              <ul className="mt-1 grid max-h-48 gap-x-5 gap-y-0.5 overflow-y-auto sm:grid-cols-2">{rest.map((v) => row(v, false))}</ul>
            </details>
          )}
        </>
      ) : <p className="py-8 text-center text-muted">None yet</p>}
    </section>
  );
}
