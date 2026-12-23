import type { FlagStat } from "@/core/deck-rules";

/** Every flag's share of the main deck, and how many cards with it an opening hand has on average. */
export function FlagBreakdown({ stats, total, handSize }: { stats: FlagStat[]; total: number; handSize: number }) {
  return (
    <section aria-label="Flag breakdown" className="panel mt-3 p-4 text-sm">
      <h2 className="font-semibold">Flag breakdown <span className="font-normal text-muted">of {total} main cards</span></h2>
      {stats.length ? (
        <>
          <table className="mt-2 text-left [&_td]:py-1 [&_td]:pr-6 [&_th]:pr-6 [&_th]:font-medium [&_th]:text-muted">
            <thead><tr><th scope="col">Flag</th><th scope="col">Cards</th><th scope="col">Share</th>{handSize > 0 && <th scope="col">Average in opening {handSize}</th>}</tr></thead>
            <tbody className="tabular-nums">
              {stats.map((s) => <tr key={s.flag}><td className="font-medium">{s.flag}</td><td>{s.count}</td><td>{(s.share * 100).toFixed(1)}%</td>{handSize > 0 && <td>{s.drawn.toFixed(2)}</td>}</tr>)}
            </tbody>
          </table>
          <p className="mt-2 text-muted">A card with several flags counts for each of them.</p>
        </>
      ) : <p className="mt-2 text-muted">No card in the main deck has a flag yet. Suggest flags adds some for you, or open a card to choose your own.</p>}
    </section>
  );
}
