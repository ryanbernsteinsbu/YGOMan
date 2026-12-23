"use client";

import { ArrowRight, Clock, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { sendDraftAction } from "./draft-action";
import { sendDuelAction } from "./duel-action";

const CHECK_MS = 10_000;

/** Pops up when a friend invites you to a draft or duel, on whichever page you are. */
export function Invites({ invites }: { invites: { kind: "draft" | "duel"; token: string; name: string | null; hostName: string }[] }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const known = invites.map((i) => i.token).join();
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return; // forgotten tabs would keep a hosted database awake
      const res = await fetch("/api/invites").catch(() => null);
      if (res?.ok && ((await res.json()) as string[]).join() !== known) router.refresh(); // also updates the number in the menu
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [known, router]);
  return (
    <div role="status" className="fixed inset-x-4 bottom-4 z-50 ml-auto grid gap-2 sm:left-auto sm:w-88">
      {invites.filter((i) => !hidden.includes(i.token)).map((i) => (
        <div key={i.token} className="rounded-xl border border-accent bg-panel p-4 text-sm shadow-xl">
          <p><b>{i.hostName}</b> {i.kind === "duel" ? "wants to duel you." : <>invited you to draft <b>{i.name}</b>.</>}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link className="btn-main" href={`/${i.kind}/${i.token}`}><ArrowRight />Open</Link>
            <button className="btn" onClick={() => setHidden([...hidden, i.token])}><Clock />Later</button>
            <button className="btn" onClick={async () => { setHidden([...hidden, i.token]); await (i.kind === "duel" ? sendDuelAction : sendDraftAction)(i.token, { type: "leave" }); router.refresh(); }}><X />Decline</button>
          </div>
        </div>
      ))}
    </div>
  );
}
