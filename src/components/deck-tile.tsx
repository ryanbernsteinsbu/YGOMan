import { Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { deleteDeck } from "@/app/actions";
import { ActionButton } from "./action-button";
import { Link } from "./link";
import { ThreeCards } from "./three-cards";

export const TILES = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";

/** A deck or cube in a grid of `TILES`: its first three cards, its name, and what `children` say about it. */
export const DeckTile = ({ id, name, href, cards, mine, children }: { id: number; name: string; href: string; cards: number[]; mine: boolean; children: ReactNode }) => (
  <li className="panel flex flex-col p-2.5 focus-within:border-accent hover:border-accent">
    <Link href={href}>
      <ThreeCards ids={[...new Set(cards)]} />
      <span className="mt-2 line-clamp-2 font-medium wrap-anywhere">{name}</span>
    </Link>
    <div className="mt-1 flex flex-1 justify-between gap-1">
      <p className="min-w-0 text-sm text-muted">{children}</p>
      {mine && <span className="self-end"><ActionButton className="btn px-2.5!" action={deleteDeck.bind(null, id)} confirm={`Delete “${name}”? This can't be undone.`}><Trash2 /><span className="sr-only">Delete {name}</span></ActionButton></span>}
    </div>
  </li>
);
