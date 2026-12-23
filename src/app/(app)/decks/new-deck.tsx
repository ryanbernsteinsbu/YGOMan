"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDeck, importDeck } from "@/app/actions";
import { ListInput } from "@/components/list-text";
import type { DeckKind } from "@/core/deck-rules";
import { useAction } from "@/components/use-action";

export function NewDeck({ games, kind = "deck" }: { games: { id: string; name: string }[]; kind?: Exclude<DeckKind, "drafted"> }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [text, setText] = useState("");
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {games.map((g) => (
          <button key={g.id} className="btn-main" disabled={pending} onClick={() => run(() => createDeck(g.id, kind), (id) => router.push(`/${kind}s/${id}`))}>
            <Plus />New {games.length > 1 ? `${g.name} ${kind}` : kind}
          </button>
        ))}
      </div>
      <details className="panel p-4">
        <summary className="cursor-pointer font-medium">Import a {kind} from a YDK or CSV file, or a YDKE link</summary>
        <div className="mt-3">
          <ListInput text={text} onText={setText} pending={pending} submit={`Import ${kind}`} onRead={(list) => run(() => importDeck(list, kind), ({ id, unknown }) => {
            if (unknown.length) window.alert(`These cards weren't found, so they were left out: ${unknown.join(", ")}`);
            router.push(`/${kind}s/${id}`);
          })} />
        </div>
      </details>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
