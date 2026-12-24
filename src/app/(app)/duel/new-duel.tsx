"use client";

import { FlaskConical, Swords } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDuel } from "@/app/actions";
import { useAction } from "@/components/use-action";

/** `format` is what the deck was built for. Drafted decks have none. */
interface DeckOption { id: number; game: string; format: string | null; name: string }

export function NewDuel({ decks, formats, friends, preferred, opponent, automatic }: {
  /** The games that can be played by the rules automatically. */
  automatic: string[]; decks: DeckOption[]; formats: Record<string, { id: string; name: string }[]>; friends: { id: string; name: string; online: boolean }[]; preferred: number | null; opponent: string | null }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [deck, setDeck] = useState((decks.find((d) => d.id === preferred) ?? decks[0]).id);
  const [against, setAgainst] = useState<number | null>(null);
  const [friend, setFriend] = useState(opponent);
  const chosen = decks.find((d) => d.id === deck)!;
  const { game } = chosen;
  const [byRules, setByRules] = useState(false);
  /** undefined follows the deck, and null is no banlist. */
  const [picked, setPicked] = useState<string | null>();
  const format = picked === undefined ? chosen.format : picked;
  const open = (solo: boolean) => run(() => createDuel({ deck, format, solo, against: solo ? against : null, friend: solo ? null : friend, automatic: byRules && automatic.includes(game) }), (token) => router.push(`/duel/${token}`));
  const select = (value: number | null, onChange: (id: number | null) => void, list: DeckOption[], none?: string) => (
    <select className="field w-full" value={value ?? ""} onChange={(e) => onChange(Number(e.target.value) || null)}>
      {none && <option value="">{none}</option>}
      {list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  );
  return (
    <div className="mt-5 grid gap-4">
      <div className="grid max-w-3xl items-start gap-4 sm:grid-cols-2">
        <label className="label">Your deck{select(deck, (id) => { if (id) { setDeck(id); setPicked(undefined); } }, decks)}</label>
        <label className="label">Format
          <select className="field w-full" value={format ?? ""} onChange={(e) => setPicked(e.target.value || null)}>
            {formats[game].map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            <option value="">No banlist, any cards</option>
          </select>
          <span className="text-sm text-muted">{format === null ? "Every deck can be played." : "Both decks have to follow its banlist and points."}</span>
        </label>
      </div>
      {automatic.includes(game) && (
        <fieldset className="grid max-w-3xl gap-2 sm:grid-cols-2">
          <legend className="label mb-1">How it is played</legend>
          {([[false, "By hand", "You move every card yourselves, like at a real table. Only the banlist is checked."], [true, "Automatic", "The game knows the rules and card effects, and only offers what is allowed."]] as const).map(([value, name, text]) => (
            <label key={name} className="panel flex cursor-pointer items-start gap-3 p-3 has-checked:border-accent has-checked:bg-accent/15"><input type="radio" name="rules" className="mt-1 size-4 accent-accent" checked={byRules === value} onChange={() => setByRules(value)} /><span><b className="block">{name}</b><span className="text-sm text-muted">{text}</span></span></label>
          ))}
          {/* The licence of the engine and the scripts asks for this link. */}
          <p className="text-xs text-muted sm:col-span-2">Automatic duels use the EDOPro engine and card scripts by <a className="link" href="https://github.com/ProjectIgnis">Project Ignis</a> (AGPL-3.0). <a className="link" href="https://github.com/ryanbernsteinsbu/YGOMan">Source code of this app</a></p>
        </fieldset>
      )}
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
              {friends.map((f) => <option key={f.id} value={f.id}>{f.name}{f.online && " · Online"}</option>)}
            </select>
          </label>
          <button className="btn-main justify-self-start" disabled={pending} onClick={() => open(false)}><Swords />{friend ? "Send the duel" : "Open a duel"}</button>
        </section>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
