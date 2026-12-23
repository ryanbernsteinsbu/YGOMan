import type { FlagStat } from "@/core/deck-rules";

const Bar = ({ share }: { share: number }) => (
  <span aria-hidden className="block h-3 rounded-r bg-line/60"><span className="block h-full rounded-r bg-[var(--series-1)]" style={{ width: `${share * 100}%` }} /></span>
);

/** Every flag's share of the main deck, and how many cards with it an opening hand has on average. */
export function FlagBreakdown({ stats, total, handSize }: { stats: FlagStat[]; total: number; handSize: number }) {
  return (
    <section aria-label="Flags" className="panel p-3 text-sm">
      <h2 className="font-semibold">Flags <span className="font-normal text-muted">of {total} main cards</span></h2>
      {stats.length ? (
        <>
          <table className="mt-2 w-full text-left [&_td]:py-1 [&_td]:pr-4 [&_th]:pr-4 [&_th]:font-medium [&_th]:text-muted">
            <thead><tr><th scope="col" className="max-sm:w-1/2">Flag</th><th scope="col" className="w-1/2 max-sm:hidden"><span className="sr-only">Bar</span></th><th scope="col">Share</th><th scope="col">Cards</th>{handSize > 0 && <th scope="col">Average in opening {handSize}</th>}</tr></thead>
            <tbody className="tabular-nums">
              {stats.map((s) => (
                <tr key={s.flag}>
                  <td className="font-medium">{s.flag}<span className="sm:hidden"><Bar share={s.share} /></span></td>
                  <td className="max-sm:hidden"><Bar share={s.share} /></td>
                  <td>{(s.share * 100).toFixed(1)}%</td><td>{s.count}</td>{handSize > 0 && <td>{s.drawn.toFixed(2)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-muted">A full bar is the whole main deck. A card with several flags counts for each of them.</p>
        </>
      ) : <p className="mt-2 text-muted">No card in the main deck has a flag yet. Suggest flags adds some for you, or open a card to choose your own.</p>}
    </section>
  );
}
