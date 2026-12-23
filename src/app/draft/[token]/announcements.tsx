"use client";

import { ChevronRight, Megaphone } from "lucide-react";
import type { DraftView } from "@/core/drafts";
import type { Act } from "./use-draft";

/** Sudden rules for everyone's duels, once the draft is over. */
export function Announcements({ announcements: a, isHost, act }: { announcements: NonNullable<DraftView["announcements"]>; isHost: boolean; act: Act }) {
  const [now, ...before] = a.rules;
  const every = a.every === 1 ? "every round" : `every ${a.every} rounds`;
  return (
    <section aria-label={`${a.name}'s rules`} className="panel mt-3 border-accent p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">{a.name}&apos;s rules</h2>
        {a.round > 0 && <p className="text-sm text-muted"><b className="text-ink">Round {a.round}</b> · next rule in round {a.round - (a.round % a.every) + a.every}</p>}
        {isHost && (
          <span className="ml-auto flex flex-wrap gap-2">
            <button className="btn" onClick={() => act({ type: "announce" })}><Megaphone />Announce a rule now</button>
            <button className="btn-main" onClick={() => act({ type: "round", n: a.round + 1 })}><ChevronRight />{a.round ? "Next round" : "Start round 1"}</button>
          </span>
        )}
      </div>
      <p role="status" className="my-4 text-center text-2xl font-bold text-balance">
        {now ?? <span className="text-base font-normal text-muted">{a.round ? "No rule yet." : isHost ? "Build your decks. Start round 1 when everyone is ready to duel." : `Build your deck. ${a.name} starts when the host says so.`}</span>}
      </p>
      <p className="text-sm text-muted">
        There&apos;s a new rule {every}, for all duels at once.{isHost && " Press Next round each time a round of the duels ends."} Finish the current chain, then follow the rule right away. It isn&apos;t a card effect, so nothing can negate it.
      </p>
      {before.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer">Earlier rules</summary>
          <ol className="mt-2 list-disc pl-5 text-muted">{before.map((r, i) => <li key={a.count - i}>{r}</li>)}</ol>
        </details>
      )}
    </section>
  );
}
