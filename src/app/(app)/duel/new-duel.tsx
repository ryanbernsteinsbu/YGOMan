"use client";

import { FlaskConical, Swords } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDuel } from "@/app/actions";
import { useAction } from "@/components/use-action";

interface DeckOption { id: number; game: string; name: string }

export function NewDuel({ decks, friends, preferred }: { decks: DeckOption[]; friends: { id: string; name: string }[]; preferred: number | null }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [deck, setDeck] = useState((decks.find((d) => d.id === preferred) ?? decks[0]).id);
  const [against, setAgainst] = useState<number | null>(null);
  const [friend, setFriend] = useState<string | null>(null);
  const game = decks.find((d) => d.id === deck)?.game;
  const open = (solo: boolean) => run(() => createDuel({ deck, solo, against: solo ? against : null, friend: solo ? null : friend }), (token) => router.push(`/duel/${token}`));
  const select = (value: number | null, onChange: (id: number | null) => void, list: DeckOption[], none?: string) => (
    <select className="field w-full" value={value ?? ""} onChange={(e) => onChange(Number(e.target.value) || null)}>
      {none && <option value="">{none}</option>}
      {list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  );
  return (
    <div className="mt-5 grid gap-4">
      <label className="label max-w-md">Your deck{select(deck, (id) => id && setDeck(id), decks)}</label>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="panel grid content-start gap-3 p-4">
          <h2 className="font-semibold">Test alone</h2>
          <label className="label">Opponent&apos;s deck, which you play too{select(against, setAgainst, decks.filter((d) => d.game === game), "Nobody, just try hands and combos")}</label>
          <button className="btn-main justify-self-start" disabled={pending} onClick={() => open(true)}><FlaskConical />Start testing</button>
        </section>
        <section className="panel grid content-start gap-3 p-4">
          <h2 className="font-semibold">Play a friend</h2>
          <label className="label">Invite
            <select className="field w-full" value={friend ?? ""} onChange={(e) => setFriend(e.target.value || null)}>
              <option value="">Nobody yet, I&apos;ll send the link</option>
              {friends.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <button className="btn-main justify-self-start" disabled={pending} onClick={() => open(false)}><Swords />Open a duel</button>
        </section>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
