"use client";

import { Megaphone, Play, Square } from "lucide-react";
import type { DraftView } from "@/core/drafts";
import { useSecondsLeft } from "./countdown";
import type { Act } from "./use-draft";

/** Sudden rules for everyone's duels, once the draft is over. */
export function Announcements({ announcements: a, received, isHost, act }: {
  announcements: NonNullable<DraftView["announcements"]>; received: number; isHost: boolean; act: Act;
}) {
  const [now, ...before] = a.rules;
  return (
    <section aria-label={`${a.name}'s rules`} className="panel mt-3 border-accent p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">{a.name}&apos;s rules</h2>
        {a.msLeft !== null && <NextRule key={a.count} deadline={received + a.msLeft} of={a.minutes * 60} />}
        {isHost && (
          <span className="ml-auto flex flex-wrap gap-2">
            {a.minutes > 0 && (a.msLeft === null
              ? <button className="btn" onClick={() => act({ type: "clock", on: true })}><Play />Start the clock</button>
              : <button className="btn" onClick={() => act({ type: "clock", on: false })}><Square />Stop the clock</button>)}
            <button className="btn-main" onClick={() => act({ type: "announce" })}><Megaphone />Announce a rule now</button>
          </span>
        )}
      </div>
      <p role="status" className="my-4 text-center text-2xl font-bold text-balance">{now ?? <span className="text-base font-normal text-muted">{isHost ? `Build your decks. When everyone is ready to duel, ${a.minutes > 0 ? "start the clock" : "announce a rule every few turns"}.` : `Build your deck. ${a.name} starts when the host says so.`}</span>}</p>
      <p className="text-sm text-muted">
        {a.minutes > 0 ? `There's a new rule every ${a.minutes === 1 ? "minute" : `${a.minutes} minutes`}, for all duels at once. ` : "Each rule is for all duels at once. "}
        Finish the current chain, then follow it right away. It isn&apos;t a card effect, so nothing can negate it.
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

function NextRule({ deadline, of }: { deadline: number; of: number }) {
  const left = useSecondsLeft(deadline, of);
  return <p role="timer" className="text-sm text-muted">Next rule in <b className="text-ink tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</b></p>;
}
