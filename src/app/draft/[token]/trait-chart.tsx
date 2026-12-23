import { type Cards, countTraits } from "@/core/deck-rules";
import type { DeckSettings } from "@/games/types";

const NAMED = 3;

/** How your cards divide over one trait, such as archetypes: the biggest ones in words, and a bar for each. */
export function TraitChart({ trait, ids, cards }: { trait: DeckSettings["traits"][number]; ids: number[]; cards: Cards }) {
  const { of, values } = countTraits(ids, cards, trait.id);
  const most = values[0]?.count ?? 0;
  const color = (v: (typeof values)[number]) => trait.colors?.[v.name] ?? (v.slot === null ? "var(--muted)" : `var(--series-${v.slot + 1})`);
  const share = (n: number) => `${Math.round((n / of) * 100)}%`;
  const number = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
  return (
    <section aria-label={trait.name} className="panel flex min-h-44 min-w-0 flex-col p-3 text-sm">
      <h2 className="font-semibold">{trait.name} <span className="font-normal text-muted">of your {of} {trait.of}</span></h2>
      {values.length ? (
        <>
          <ol className="mt-1">
            {values.slice(0, NAMED).map((v) => (
              <li key={v.name} className="flex items-center gap-2">
                <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: color(v) }} />
                <span className="min-w-0 truncate font-medium">{v.name}</span>
                <span className="ml-auto shrink-0 text-muted tabular-nums"><b className="text-ink">{share(v.count)}</b> · {number(v.count)}</span>
              </li>
            ))}
          </ol>
          <ul aria-label={`All ${trait.name.toLowerCase()}`} className="mt-auto flex h-16 items-end gap-0.5 border-b border-line pt-2">
            {values.map((v, i) => (
              <li key={v.name} tabIndex={0} aria-label={`${v.name}: ${share(v.count)}, ${number(v.count)}`} className="group relative flex h-full max-w-6 min-w-0 flex-1 items-end">
                <span className="w-full rounded-t group-hover:brightness-125" style={{ background: color(v), height: `${(v.count / most) * 100}%` }} />
                <span aria-hidden className={`pointer-events-none absolute bottom-full z-20 mb-1 hidden rounded-lg border border-line bg-panel px-2.5 py-1.5 whitespace-nowrap shadow-xl group-hover:block group-focus:block ${i < values.length / 2 ? "left-0" : "right-0"}`}>
                  <b className="tabular-nums">{share(v.count)}</b> · {number(v.count)}<span className="block text-muted">{v.name}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="my-auto text-center text-muted">None yet</p>}
    </section>
  );
}
