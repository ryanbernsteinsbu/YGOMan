import type { Metadata } from "next";
import { Link } from "@/components/link";
import { requireUser } from "@/core/auth";
import { listDecks } from "@/core/decks";
import { db } from "@/db";

export const metadata: Metadata = { title: "Realize" };

export default async function Realize() {
  const me = await requireUser();
  const all = await listDecks(db, me.id);
  const cubes = all.filter((d) => d.kind === "cube");
  const section = (name: string, list: typeof all) => (
    <section>
      <h2 className="font-semibold">{name}</h2>
      {list.length ? (
        <ul className="panel mt-2 divide-y divide-line">
          {list.map((d) => (
            <li key={d.id} className="p-3">
              <Link className="link font-medium" href={`/realize/${d.id}`}>{d.name}</Link>
              {d.userId !== me.id && <span className="block text-sm text-muted">{d.userName}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-muted">No {name.toLowerCase()} yet.</p>}
    </section>
  );
  return (
    <>
      <h1>Realize</h1>
      <p className="mt-2 text-muted">Pick a deck or a cube to see which of its cards you have, which ones friends can lend you, and what is missing.</p>
      <div className="mt-6 grid items-start gap-8 md:grid-cols-2">
        {section("Decks", all.filter((d) => d.kind !== "cube"))}
        {section("Cubes", cubes)}
      </div>
    </>
  );
}
