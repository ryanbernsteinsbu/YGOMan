"use client";

import { Check, Link as LinkIcon, LogIn, LogOut, Play, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { saveListText } from "@/components/list-text";
import { type DraftSettings, whyNotStart } from "@/core/draft-rules";
import type { DraftView } from "@/core/drafts";
import type { DeckSettings } from "@/games/types";
import type { Act } from "./use-draft";

export function WaitingRoom({ token, view, game, friends, signedIn, act }: {
  token: string; view: DraftView; game: DeckSettings; friends: { id: string; name: string }[]; signedIn: boolean; act: Act;
}) {
  const [copied, setCopied] = useState(false);
  const { settings } = view;
  const problem = whyNotStart(settings, view.players.length, view.cube);
  const free = friends.filter((f) => !view.players.some((p) => p.id === f.id) && !view.invited.some((i) => i.id === f.id));
  return (
    <div className="mt-3 grid items-start gap-4 lg:grid-cols-[1fr_1.4fr]">
      <div className="grid gap-4">
        {view.me === null && (
          <section className="panel grid gap-3 p-4">
            <h2 className="font-semibold">Join this draft</h2>
            {signedIn ? <button className="btn-main justify-self-start" onClick={() => act({ type: "join" })}><LogIn />Join</button> : (
              <>
                <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act({ type: "join", name: String(new FormData(e.currentTarget).get("name")) }); }}>
                  <label className="label flex-1">Your name<input name="name" className="field w-full" required maxLength={30} autoComplete="nickname" /></label>
                  <button className="btn-main"><LogIn />Join as a guest</button>
                </form>
                <p className="text-sm text-muted">Have an account? <Link className="link" href={`/login?next=/draft/${token}`}>Sign in</Link> to keep your deck in the app. Guests can still download theirs.</p>
              </>
            )}
          </section>
        )}
        <section className="panel p-4">
          <h2 className="font-semibold">Players <span className="font-normal text-muted">{view.players.length} of {settings.maxPlayers}</span></h2>
          <ul className="mt-2 divide-y divide-line">
            {view.players.map((p) => (
              <li key={p.id} className="flex min-h-12 items-center justify-between gap-2">
                <span className={p.online ? "" : "text-muted"}>
                  {p.name}<span className="text-sm text-muted">{p.host && " · Host"}{p.guest && " · Guest"}{p.id === view.me && " · You"}{!p.online && " · Away"}</span>
                </span>
                {view.isHost && !p.host && !p.bot && <button className="btn" onClick={() => act({ type: "remove", player: p.id })}><X />Remove</button>}
              </li>
            ))}
            {view.invited.map((i) => <li key={i.id} className="flex min-h-12 items-center text-muted">{i.name} · Invited</li>)}
          </ul>
        </section>
        <section className="panel grid gap-3 p-4">
          <h2 className="font-semibold">Invite people</h2>
          <button className="btn justify-self-start" onClick={async () => { await saveListText(window.location.href, "", null); setCopied(true); }}>{copied ? <Check /> : <LinkIcon />}{copied ? "Link copied" : "Copy link"}</button>
          <p className="text-sm text-muted">Anyone with the link can join. They don&apos;t need an account.</p>
          {free.length > 0 && <div className="flex flex-wrap gap-2">{free.map((f) => <button key={f.id} className="btn" onClick={() => act({ type: "invite", userId: f.id })}><UserPlus />Invite {f.name}</button>)}</div>}
        </section>
        {view.rules && <section className="panel p-4"><h2 className="font-semibold">House rules</h2><p className="mt-2 text-sm whitespace-pre-line">{view.rules}</p></section>}
      </div>

      <section className="panel p-4" aria-label="Settings">
        <h2 className="font-semibold">Settings {!view.isHost && <span className="font-normal text-muted">chosen by the host</span>}</h2>
        <Settings settings={settings} announcer={view.announcer} cube={view.cube} game={game} disabled={!view.isHost} onChange={(change) => act({ type: "settings", settings: change })} />
        <div className="mt-4 border-t border-line pt-4">
          {view.isHost ? (
            <>
              <div className="flex flex-wrap gap-2">
                <button className="btn-main min-h-12! px-8!" disabled={problem !== null} onClick={() => act({ type: "start" })}><Play />Start draft</button>
                <button className="btn min-h-12!" onClick={() => window.confirm("Close this draft for everyone?") && act({ type: "close" })}><X />Close draft</button>
              </div>
              {problem && <p className="mt-2 text-sm text-danger">{problem}{view.cubeId !== null && <> <Link className="link" href={`/cubes/${view.cubeId}`}>Open the cube</Link></>}</p>}
            </>
          ) : view.me !== null && (
            <div className="flex flex-wrap items-center gap-3"><p>Waiting for the host to start.</p><button className="btn" onClick={() => act({ type: "leave" })}><LogOut />Leave</button></div>
          )}
        </div>
      </section>
    </div>
  );
}

function Settings({ settings: s, announcer, cube, game, disabled, onChange }: {
  settings: DraftSettings; announcer: string | null; cube: DraftView["cube"]; game: DeckSettings; disabled: boolean; onChange: (change: Partial<DraftSettings>) => void;
}) {
  const extra = game.zones.filter((z) => !z.any)[1]?.name.toLowerCase();
  const number = (key: { [K in keyof DraftSettings]: DraftSettings[K] extends number ? K : never }[keyof DraftSettings], label: string) => (
    <NumberField key={key} label={label} value={s[key]} disabled={disabled} onChange={(n) => onChange({ [key]: n })} />
  );
  const choice = <K extends "extra" | "passing" | "timeout">(key: K, label: string, options: Record<DraftSettings[K], string>) => (
    <label className="label">{label}
      <select className="field" disabled={disabled} value={s[key]} onChange={(e) => onChange({ [key]: e.target.value })}>
        {Object.entries<string>(options).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </label>
  );
  return (
    <fieldset className="mt-3 grid items-end gap-3 sm:grid-cols-2">
      {number("packs", "Main packs per player")}
      {number("packSize", "Cards in each main pack")}
      {extra && choice("extra", `Cards for the ${extra}`, { first: "In their own packs, first", mixed: "Mixed into the main packs" })}
      {extra && s.extra === "first" && <div className="grid grid-cols-2 gap-3">{number("extraPacks", "Extra packs")}{number("extraPackSize", "Cards in each")}</div>}
      {number("take", "Cards picked per turn")}
      {number("burn", "Cards thrown away per turn")}
      {number("timer", "Seconds to pick (0 for no limit)")}
      {choice("timeout", "When time runs out", { random: "Pick a random card", selected: "Pick the selected card" })}
      {choice("passing", "Passing packs", { free: "As soon as you've picked", together: "When everyone has picked" })}
      {number("mainMin", "Smallest main deck")}
      {number("maxPlayers", "Most players")}
      {number("bots", "Bots, for testing")}
      <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-accent" disabled={disabled} checked={s.randomSeats} onChange={(e) => onChange({ randomSeats: e.target.checked })} />Random seats</label>
      {announcer && (
        <div className="grid gap-2 sm:col-span-2">
          <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-accent" disabled={disabled} checked={s.announcer} onChange={(e) => onChange({ announcer: e.target.checked })} />{announcer} mode: sudden rules during the duels after the draft</label>
          {s.announcer && number("announceEvery", "Minutes between rules (0 for only when the host says so)")}
        </div>
      )}
      <p className="text-sm text-muted sm:col-span-2">The cube has {cube.main} main and {cube.extra} extra cards.{cube.free > 0 && ` Every player also gets ${cube.free} for free.`}</p>
    </fieldset>
  );
}

/** Keeps what is being typed until the box is left, so updates from the server can't change it halfway. */
function NumberField({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="label">{label}
      <input
        type="number" min={0} inputMode="numeric" className="field w-full" disabled={disabled} value={typed ?? value}
        onFocus={() => setTyped(String(value))} onBlur={() => setTyped(null)}
        onChange={(e) => { setTyped(e.target.value); if (Number.isInteger(e.target.valueAsNumber)) onChange(e.target.valueAsNumber); }}
      />
    </label>
  );
}
