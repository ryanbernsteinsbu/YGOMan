"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDeck, importDeck } from "@/app/actions";
import { ListInput } from "@/components/list-text";
import { useAction } from "@/components/use-action";

export function NewDeck({ games }: { games: { id: string; name: string }[] }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [text, setText] = useState("");
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {games.map((g) => (
          <button key={g.id} className="btn-main" disabled={pending} onClick={() => run(() => createDeck(g.id), (id) => router.push(`/decks/${id}`))}>
            New {games.length > 1 ? `${g.name} deck` : "deck"}
          </button>
        ))}
      </div>
      <details className="panel p-4">
        <summary className="cursor-pointer font-medium">Import a deck from a YDK file or YDKE link</summary>
        <div className="mt-3">
          <ListInput text={text} onText={setText} pending={pending} submit="Import deck" onRead={(list) => run(() => importDeck(list), ({ id, unknown }) => {
            if (unknown.length) window.alert(`These cards weren't found, so they were left out: ${unknown.join(", ")}`);
            router.push(`/decks/${id}`);
          })} />
        </div>
      </details>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
