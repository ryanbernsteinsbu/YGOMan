import type { Metadata } from "next";
import { Link } from "@/components/link";
import { notFound } from "next/navigation";
import { compareWithCollections } from "@/core/availability";
import { requireUser } from "@/core/auth";
import { usedIds } from "@/core/deck-rules";
import { getDeck } from "@/core/decks";
import { db } from "@/db";
import { getGame } from "@/games";

export const metadata: Metadata = { title: "Do I have the cards?" };

const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function RealizeOne({ params, searchParams }: PageProps<"/realize/[id]">) {
  const me = await requireUser();
  const id = Number((await params).id);
  const deck = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await getDeck(db, me.id, id) : null;
  if (!deck) notFound();
  const cube = deck.kind === "cube";
  const { show } = await searchParams;
  const all = await compareWithCollections(db, me.id, usedIds(deck.kind, getGame(deck.game).deck, deck.doc));
  const total = (of: (c: (typeof all)[number]) => number) => all.reduce((n, c) => n + of(c), 0);
  const [wanted, borrow, missing] = [total((c) => c.wanted), total((c) => c.borrow), total((c) => c.missing)];
  const unpriced = total((c) => (c.price === null ? c.missing : 0));
  const views = [
    { id: undefined, name: "All", n: wanted, rows: all },
    { id: "have", name: "You have", n: wanted - borrow - missing, rows: all.filter((c) => c.wanted > c.borrow + c.missing) },
    { id: "borrow", name: "Friends can lend", n: borrow, rows: all.filter((c) => c.borrow) },
    { id: "missing", name: "Missing", n: missing, rows: all.filter((c) => c.missing) },
  ];
  const view = views.find((v) => v.id === show) ?? views[0];
  return (
    <>
      <p className="text-sm"><Link className="link" href="/realize">Realize</Link></p>
      <h1>{deck.name}</h1>
      <p className="mt-1 text-sm"><Link className="link" href={`/${cube ? "cubes" : "decks"}/${id}`}>Open the {cube ? "cube" : "deck"}</Link></p>
      <p className="mt-2 text-muted">
        {!wanted ? `This ${cube ? "cube" : "deck"} has no cards yet.` : missing ? `Buying what's missing costs about ${dollars(total((c) => c.missing * (c.price ?? 0)))}${unpriced ? `, plus ${unpriced} without a known price` : ""}.` : borrow ? "You can build it if your friends lend you some cards." : "You have everything."}
        {" "}Any printing counts. Cards you&apos;ve lent out or promised don&apos;t.{cube && " Cards that are free for every player count once."}
      </p>
      <nav aria-label="Show" className="mt-5 flex flex-wrap gap-2">
        {views.map((v) => (
          <Link key={v.name} className="btn aria-[current=page]:border-accent aria-[current=page]:bg-accent/15" aria-current={v === view ? "page" : undefined} href={v.id ? `?show=${v.id}` : "?"} scroll={false}>
            {v.name} <b className="ml-2 tabular-nums">{v.n}</b>
          </Link>
        ))}
      </nav>
      {view.rows.length > 0 && (
        <div className="panel mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted"><tr>{["Card", "Needed", "You have", "Friends can lend", "Missing", "Cheapest"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {view.rows.map((c) => (
                <tr key={c.id}>
                  <td className="p-3"><span className="font-medium">{c.name}</span><span className="block text-xs text-muted">{c.typeLine}</span></td>
                  <td className="p-3 tabular-nums">{c.wanted}</td>
                  <td className="p-3 tabular-nums">{c.have}{c.lent > 0 && <span className="text-muted"> ({c.lent} lent out)</span>}</td>
                  <td className="p-3">{c.friends.map((f, i) => <span key={f.id}>{i > 0 && ", "}<Link className="link" href={`/collection?${new URLSearchParams({ owner: f.id, name: c.name })}`}>{f.name}</Link> {f.count}</span>)}</td>
                  <td className={`p-3 tabular-nums ${c.missing ? "font-semibold text-danger" : ""}`}>{c.missing}</td>
                  <td className="p-3 tabular-nums">{c.price === null ? "unknown" : dollars(c.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
