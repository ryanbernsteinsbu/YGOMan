"use client";

import { Link } from "./link";
import { usePathname } from "next/navigation";

const LINKS = [["/collection", "Collection"], ["/decks", "Decks"], ["/cubes", "Cubes"], ["/duel", "Duel"], ["/realize", "Realize"], ["/add", "Add cards"], ["/locations", "Locations"], ["/loans", "Loans"], ["/friends", "Friends"]] as const;

export function Nav({ badges }: { badges: Partial<Record<string, number>> }) {
  const path = usePathname();
  return (
    <nav className="-mx-1 flex flex-wrap gap-1 p-1">
      {LINKS.map(([href, name]) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href || path.startsWith(`${href}/`) ? "page" : undefined}
          className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:text-ink aria-[current=page]:bg-panel aria-[current=page]:text-ink"
        >
          {name}
          {!!badges[href] && (
            <span className="rounded-full bg-accent px-1.5 text-xs text-bg tabular-nums">{badges[href]}<span className="sr-only"> waiting for you</span></span>
          )}
        </Link>
      ))}
    </nav>
  );
}
