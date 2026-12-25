import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { addsUp, type AskPick, boardFor, type DuelState, duelView, keyOf, playDuel, type Respond, type Seat, seenBy, startDuel } from "@/core/duel-rules";
import type { RuledGame, RuleLibrary } from "@/games/types";
import { board } from "@/games/ygo/duel";
import { OcgCoreInternal } from "ocgcore-wasm";
import { Rules, withEngine } from "@/games/ygo/engine";
import { referee } from "@/games/ygo/referee";

// Duels played out card by card, with results known from the official rulings. In tests the referee also compares its table with
// the engine's after every step, so each of these checks far more than what it says.
// The rule files are a small part of Project Ignis (CardScripts and BabelCDB, AGPL), as loadRules makes them.
const files = new Map(Object.entries(JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/ygo-rules.json.gz", import.meta.url))).toString()) as Record<string, string>));
const cards = new Map([...files].filter(([name]) => name.startsWith("card:")).map(([name, body]) => [JSON.parse(body).name as string, Number(name.slice(5))]));
const idOf = (name: string) => { const id = cards.get(name); if (!id) throw new Error(`${name} isn't in the fixture`); return id; };
const nameOf = (id?: number) => [...cards].find(([, x]) => x === id)?.[0] ?? String(id);
const library: RuleLibrary = {
  read: async (names) => new Map(names.flatMap((n) => (files.has(n) ? [[n, files.get(n)!]] : []))),
  cardIds: async (ids) => new Map(ids.map((id) => [id, Number(id)])),
  externalId: async (id) => String(id),
};

const FILLER = "Skull Servant";
let seeds = 1;
/** Hands and decks are given from the top, and filled up with Skull Servants. */
async function duel(mine: string[], theirs: string[], { classic = false, extra = [] as string[], deck = 40 } = {}) {
  const table = boardFor(board, classic ? ["goat"] : ["tcg"]);
  const main = (list: string[]) => [...list, ...Array<string>(Math.max(0, deck - list.length)).fill(FILLER)].map(idOf);
  const decks = [{ main: main(mine), extra: extra.map(idOf) }, { main: main(theirs), extra: [] as number[] }];
  let s: DuelState = startDuel(table, [decks[0], decks[1]], 0, 0);
  // Laid in the order the test wants instead of shuffled.
  for (const seat of [0, 1] as const) for (const pile of ["main", "extra"] as const) s.zones[keyOf(seat, pile === "main" ? "deck" : "extra")].forEach((card, i) => { card.id = decks[seat][pile][i]; });
  s.ruled = true;
  s = playDuel(s, table, 0, { do: "first", first: true });
  const list = (seat: Seat, pile: "main" | "extra") => decks[seat][pile].map(String).reverse();
  const game: RuledGame = {
    seed: [seeds++, 2, 3, 4].map((n) => n.toString(16).padStart(16, "0")).join("-"), release: 1, first: 0, classic,
    decks: [{ main: list(0, "main"), extra: list(0, "extra") }, { main: list(1, "main"), extra: list(1, "extra") }], answers: [],
  };
  const d = {
    s, game, log: [] as string[],
    respond: ["on", "on"] as [Respond, Respond],
    async go(picks: number[] | null) {
      const { states, answers } = await referee.play(game, d.s, picks && { n: d.s.ask!.n, picks }, d.respond, library);
      const before = d.s.logged;
      game.answers.push(...answers);
      d.s = states.at(-1)!;
      d.log.push(...d.s.log.filter((e) => e.n > before).map((e) => { let i = 0; return `${e.by}: ${e.text.replace(/%/g, () => nameOf(e.ids?.[i++]))}`; }));
    },
    get what() { const { ask } = d.s; return ask ? `${ask.by} ${ask.kind} "${ask.text}": ${ask.picks.map((p) => [p.label, p.id && nameOf(p.id), p.zone, p.phase, p.end && "end"].filter(Boolean).join(" ")).join("; ")}` : "over"; },
    find(fits: (pick: AskPick) => boolean) { const at = d.s.ask?.picks.findIndex(fits) ?? -1; if (at < 0) throw new Error(`Not offered. ${d.what}`); return at; },
    /** Takes the first zone and Attack Position, and declines to respond. */
    async settle() {
      for (let { ask } = d.s; ask; { ask } = d.s) {
        if (ask.kind === "zones") await d.go(Array.from({ length: ask.min }, (_, i) => i));
        else if (ask.text === "Battle position") await d.go([0]);
        else if (ask.none === "Pass") await d.go([]);
        else return;
      }
    },
    /** What can be done with a card right now. */
    can(seat: Seat, name: string) { return d.s.ask?.kind === "turn" && d.s.ask.by === seat ? d.s.ask.picks.filter((p) => p.id === idOf(name)).map((p) => p.label) : []; },
    get phases() { return d.s.ask?.picks.flatMap<number | string>((p) => p.phase ?? (p.end ? ["end"] : [])) ?? []; },
    async act(seat: Seat, label: string, name: string) {
      await d.settle();
      expect(d.s.ask, d.what).toMatchObject({ by: seat, kind: "turn" });
      await d.go([d.find((p) => p.id === idOf(name) && (p.label === label || (label === "Activate" && !["Normal Summon", "Special Summon", "Set", "Attack"].includes(p.label ?? ""))))]);
      // Where to put it and how is decided right away.
      while (d.s.ask?.kind === "zones" || d.s.ask?.text === "Battle position" || d.s.ask?.text.includes("attack target") || (d.s.ask?.text.includes("Tribute") && d.s.ask.picks.length === d.s.ask.min)) await d.go(d.s.ask.picks.slice(0, d.s.ask.min).map((_, i) => i));
    },
    /** Chooses cards in what is being asked. */
    async pick(seat: Seat, ...names: string[]) {
      expect(d.s.ask?.by, d.what).toBe(seat);
      const picks: number[] = [];
      for (const name of names) picks.push(d.find((p) => p.id === idOf(name) && !picks.includes(d.s.ask!.picks.indexOf(p))));
      await d.go(picks);
      while (d.s.ask?.kind === "zones") await d.go([0]);
    },
    async say(seat: Seat, label: string) { expect(d.s.ask?.by, d.what).toBe(seat); await d.go([d.find((p) => p.label === label)]); },
    async toBattle() { await d.settle(); await d.go([d.find((p) => p.phase === 3)]); await d.settle(); },
    /** Ends the turn, and discards what is too much. */
    async end() {
      const { turn } = d.s;
      await d.settle(); await d.go([d.find((p) => p.end === true)]); await d.settle();
      if (d.s.turn === turn && d.s.ask?.text.includes("discard")) { await d.go(Array.from({ length: d.s.ask.min }, (_, i) => d.s.ask!.picks.length - 1 - i)); await d.settle(); }
    },
    /** Declines until this player may respond with this card. */
    async until(seat: Seat, name: string) {
      while (d.s.ask?.none === "Pass" && !(d.s.ask.by === seat && d.s.ask.picks.some((p) => p.id === idOf(name)))) await d.go([]);
      expect(d.s.ask?.by === seat && d.s.ask.picks.some((p) => p.id === idOf(name)), `${name} isn't offered. ${d.what}`).toBe(true);
    },
    at(seat: Seat, pile: string) { return (d.s.zones[["e1", "e2"].includes(pile) ? pile : keyOf(seat, pile)] ?? []).map((c) => nameOf(c.id)); },
    /** Monsters in play on one side, without what lies under them. */
    monsters(seat: Seat) { return Object.entries(d.s.zones).flatMap(([key, c]) => (/m\d$|^e\d$/.test(key) && c[0]?.by === seat ? [nameOf(c[0].id)] : [])); },
  };
  await d.go(null);
  await d.settle();
  return d;
}

test("modern first turn: five cards, no draw, no Battle Phase, one Normal Summon", async () => {
  const d = await duel(["Gemini Elf", "Alexandrite Dragon"], []);
  expect(d.at(0, "hand")).toHaveLength(5);
  expect(d.phases).toEqual([5, "end"]);
  await d.act(0, "Normal Summon", "Gemini Elf");
  await d.settle();
  expect(d.can(0, "Alexandrite Dragon")).toEqual([]);
  expect(d.can(0, "Gemini Elf")).toEqual([]); // and it can't change its position in the turn it was Summoned
  await d.end();
  expect(d.s).toMatchObject({ turn: 2, active: 1, phase: 2 });
  expect(d.at(1, "hand")).toHaveLength(6);
  expect(d.phases).toEqual([3, 5, "end"]);
});

test("Master Rule 1 first turn: six cards and still no attack", async () => {
  const d = await duel(["Gemini Elf"], [], { classic: true });
  expect(d.at(0, "hand")).toHaveLength(6);
  expect(d.phases).toEqual([5, "end"]);
});

test("high-level monsters need their Tributes", async () => {
  const d = await duel(["Summoned Skull", "Blue-Eyes White Dragon", "Gemini Elf"], []);
  expect(d.can(0, "Summoned Skull")).toEqual([]);
  await d.act(0, "Normal Summon", "Gemini Elf");
  await d.end(); await d.end();
  expect(d.can(0, "Summoned Skull")).toEqual(["Normal Summon", "Set"]);
  expect(d.can(0, "Blue-Eyes White Dragon")).toEqual([]);
  await d.act(0, "Normal Summon", "Summoned Skull");
  await d.settle();
  expect(d.monsters(0)).toEqual(["Summoned Skull"]);
  expect(d.at(0, "grave")).toEqual(["Gemini Elf"]);
});

test("battle: damage, ties, Defense Position and direct attacks", async () => {
  const d = await duel(["Gemini Elf", "Alexandrite Dragon", "Summoned Skull"], ["Gemini Elf", "Alexandrite Dragon", "Gene-Warped Warwolf"]);
  await d.act(0, "Normal Summon", "Gemini Elf"); await d.end();
  await d.act(1, "Normal Summon", "Alexandrite Dragon");
  await d.toBattle();
  expect(d.can(1, "Alexandrite Dragon")).toEqual(["Attack"]);
  await d.act(1, "Attack", "Alexandrite Dragon"); // 2000 against 1900
  await d.settle();
  expect(d.s.life).toEqual([7900, 8000]);
  expect(d.at(0, "grave")).toEqual(["Gemini Elf"]);
  expect(d.can(1, "Alexandrite Dragon")).toEqual([]); // one attack each turn
  await d.end();
  await d.act(0, "Normal Summon", "Alexandrite Dragon");
  await d.toBattle();
  await d.act(0, "Attack", "Alexandrite Dragon");
  await d.settle();
  expect(d.s.life).toEqual([7900, 8000]);
  expect([d.monsters(0), d.monsters(1)]).toEqual([[], []]); // a tie destroys both
  await d.end();
  await d.act(1, "Normal Summon", "Gene-Warped Warwolf");
  await d.toBattle();
  await d.act(1, "Attack", "Gene-Warped Warwolf");
  await d.settle();
  expect(d.s.life).toEqual([5900, 8000]);
});

test("attacking a set monster: it is turned up, and too much DEF hurts the attacker", async () => {
  const d = await duel(["Blue-Eyes White Dragon", "Dandylion"], ["Gemini Elf"]);
  await d.act(0, "Set", "Dandylion"); await d.end();
  expect(duelView(d.s, [1], 0).zones["0:m1"].cards[0].id).toBeNull();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.toBattle();
  await d.act(1, "Attack", "Gemini Elf"); await d.settle();
  expect(d.log.join("\n")).toContain("1: attacks a face-down card with Gemini Elf");
  expect(d.s.life).toEqual([8000, 8000]); // no damage through Defense Position
  expect(d.s.zones["0:m1"][0]).toMatchObject({ token: true, up: true, turned: true }); // Dandylion's two tokens
  expect(d.s.zones["0:m2"][0]).toMatchObject({ token: true });
});

test("traps wait a turn, and Mirror Force only hits Attack Position", async () => {
  const d = await duel(["Mirror Force", "Gemini Elf"], ["Gemini Elf", "Alexandrite Dragon"]);
  await d.act(0, "Set", "Mirror Force"); await d.settle();
  expect(d.can(0, "Mirror Force")).toEqual([]);
  await d.end();
  expect(d.can(1, "Gemini Elf")).toEqual(["Normal Summon", "Set"]);
  await d.act(1, "Set", "Gemini Elf"); await d.end(); await d.end();
  await d.act(1, "Normal Summon", "Alexandrite Dragon"); await d.toBattle();
  await d.act(1, "Attack", "Alexandrite Dragon");
  await d.until(0, "Mirror Force");
  await d.pick(0, "Mirror Force"); await d.settle();
  expect(d.monsters(1)).toEqual(["Gemini Elf"]);
  expect(d.at(1, "grave")).toEqual(["Alexandrite Dragon"]);
  expect(d.s.life[0]).toBe(8000);
});

test("destroying a Spell doesn't negate it, but a Continuous Trap has to stay", async () => {
  const d = await duel(["Mystical Space Typhoon", "Mystical Space Typhoon", "Gemini Elf"], ["Raigeki", "Call of the Haunted", "Gemini Elf"]);
  await d.act(0, "Normal Summon", "Gemini Elf");
  await d.act(0, "Set", "Mystical Space Typhoon"); await d.act(0, "Set", "Mystical Space Typhoon"); await d.end();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.act(1, "Set", "Call of the Haunted");
  await d.act(1, "Activate", "Raigeki");
  await d.until(0, "Mystical Space Typhoon"); await d.pick(0, "Mystical Space Typhoon");
  await d.pick(0, "Raigeki"); await d.settle();
  expect(d.log).toContain("0: activates Mystical Space Typhoon as Chain Link 2");
  expect(d.monsters(0)).toEqual([]);
  await d.toBattle(); await d.act(1, "Attack", "Gemini Elf"); await d.end();
  await d.act(0, "Set", FILLER); await d.end();
  await d.act(1, "Activate", "Call of the Haunted").catch(() => {}); // nothing in this Graveyard yet, so it isn't offered
  expect(d.can(1, "Call of the Haunted")).toEqual([]);
});

test("a negated Summon: Solemn Judgment costs half, and the monster never was in play", async () => {
  const d = await duel(["Solemn Judgment"], ["Jinzo", "Cyber Dragon"]);
  await d.act(0, "Set", "Solemn Judgment"); await d.end();
  await d.act(1, "Set", FILLER); await d.end(); await d.end();
  await d.act(1, "Normal Summon", "Jinzo");
  await d.until(0, "Solemn Judgment"); await d.pick(0, "Solemn Judgment"); await d.settle();
  expect(d.s.life[0]).toBe(4000);
  expect(d.at(1, "grave")).toContain("Jinzo");
});

test("Jinzo stops Traps", async () => {
  const d = await duel(["Jinzo", "Gemini Elf"], ["Mirror Force"]);
  await d.act(0, "Normal Summon", "Gemini Elf"); await d.end();
  await d.act(1, "Set", "Mirror Force"); await d.end();
  await d.act(0, "Normal Summon", "Jinzo"); await d.toBattle();
  await d.act(0, "Attack", "Jinzo");
  while (d.s.ask?.none) { expect(d.s.ask.picks.map((p) => nameOf(p.id))).not.toContain("Mirror Force"); await d.go([]); }
  expect(d.s.life[1]).toBe(5600);
});

test("missing the timing: Peten can't be used after being Tributed, Sangan always is", async () => {
  const d = await duel(["Peten the Dark Clown", "Peten the Dark Clown", "Jinzo", "Sangan", "Summoned Skull"], []);
  await d.act(0, "Normal Summon", "Peten the Dark Clown"); await d.end(); await d.end();
  await d.act(0, "Normal Summon", "Jinzo"); await d.settle();
  expect(d.at(0, "grave")).toEqual(["Peten the Dark Clown"]);
  expect(d.monsters(0)).toEqual(["Jinzo"]);
  await d.end(); await d.end();
  await d.act(0, "Normal Summon", "Sangan"); await d.end(); await d.end();
  await d.act(0, "Normal Summon", "Summoned Skull");
  while (d.s.ask?.text.includes("Tribute")) await d.pick(0, "Sangan");
  await d.settle();
  expect(d.s.ask?.kind, d.what).toBe("cards"); // the search
  await d.go([0]); await d.settle();
  expect(d.log.some((l) => l.startsWith("0: adds"))).toBe(true);
});

test("Torrential Tribute clears both sides, Bottomless Trap Hole banishes from 1500 ATK", async () => {
  const d = await duel(["Torrential Tribute", "Bottomless Trap Hole", "Gemini Elf"], ["Gemini Elf", "Alexandrite Dragon"]);
  await d.act(0, "Normal Summon", "Gemini Elf"); await d.act(0, "Set", "Torrential Tribute"); await d.act(0, "Set", "Bottomless Trap Hole"); await d.end();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.until(0, "Torrential Tribute"); await d.pick(0, "Torrential Tribute"); await d.settle();
  expect([d.monsters(0), d.monsters(1)]).toEqual([[], []]);
  await d.end(); await d.end();
  await d.act(1, "Normal Summon", "Alexandrite Dragon"); await d.until(0, "Bottomless Trap Hole"); await d.pick(0, "Bottomless Trap Hole"); await d.settle();
  expect(d.at(1, "banished")).toEqual(["Alexandrite Dragon"]);
});

test("ignition effects: first right after the Summon under Master Rule 1, only later today", async () => {
  for (const classic of [true, false]) {
    const d = await duel(["Trap Hole", "Gemini Elf"], ["Tribe-Infecting Virus", "Exiled Force"], { classic });
    await d.act(0, "Normal Summon", "Gemini Elf"); await d.act(0, "Set", "Trap Hole"); await d.end();
    await d.act(1, "Normal Summon", "Exiled Force");
    const offered = d.s.ask?.by === 1 && d.s.ask.kind === "cards" && d.s.ask.picks.some((p) => nameOf(p.id) === "Exiled Force");
    expect(offered, `${classic} ${d.what}`).toBe(classic);
    if (!classic) continue;
    await d.pick(1, "Exiled Force"); await d.settle();
    if (d.s.ask?.by === 1 && d.s.ask.kind === "cards") await d.pick(1, "Gemini Elf");
    await d.settle();
    expect(d.monsters(0)).toEqual([]);
  }
});

test("Field Spells: one for both under Master Rule 1, one each today", async () => {
  for (const classic of [true, false]) {
    const d = await duel(["Umi"], ["A Legendary Ocean"], { classic });
    await d.act(0, "Activate", "Umi"); await d.end();
    await d.act(1, "Activate", "A Legendary Ocean"); await d.settle();
    expect(d.at(0, "field")).toEqual(classic ? [] : ["Umi"]);
    expect(d.at(1, "field")).toEqual(["A Legendary Ocean"]);
  }
});

test("chains: Ash Blossom from the hand, Effect Veiler only in the opponent's Main Phase", async () => {
  const d = await duel(["Ash Blossom & Joyous Spring", "Effect Veiler"], ["Pot of Greed", "Exiled Force"]);
  expect(d.can(0, "Effect Veiler")).toEqual(["Normal Summon", "Set"]);
  await d.end();
  await d.act(1, "Activate", "Pot of Greed"); await d.until(0, "Ash Blossom & Joyous Spring"); await d.pick(0, "Ash Blossom & Joyous Spring"); await d.settle();
  expect(d.at(1, "hand")).toHaveLength(5);
  expect(d.log.join()).toContain("1: has Pot of Greed negated");
  await d.act(1, "Normal Summon", "Exiled Force"); await d.until(0, "Effect Veiler"); await d.pick(0, "Effect Veiler");
  if (d.s.ask?.by === 0 && d.s.ask.kind === "cards" && !d.s.ask.none) await d.pick(0, "Exiled Force");
  await d.settle();
  expect(d.at(0, "grave")).toEqual(["Effect Veiler", "Ash Blossom & Joyous Spring"]);
});

test("Xyz: two Level 4 monsters, which lie under it, and Utopia stops an attack", async () => {
  const d = await duel(["Gemini Elf", "Alexandrite Dragon"], ["Blue-Eyes White Dragon"], { extra: ["Number 39: Utopia"] });
  await d.act(0, "Normal Summon", "Gemini Elf"); await d.end(); await d.end();
  await d.act(0, "Normal Summon", "Alexandrite Dragon"); await d.settle();
  await d.act(0, "Special Summon", "Number 39: Utopia");
  while (d.s.ask?.kind === "cards" && !d.s.ask.none?.startsWith("Don't")) { const i = d.s.ask.picks.findIndex((p) => !p.chosen); if (i < 0 || (d.s.ask.none === "Done")) await d.go([]); else await d.go(d.s.ask.min > 1 ? [0, 1] : [i]); }
  await d.settle();
  const [key, stack] = Object.entries(d.s.zones).find(([, c]) => nameOf(c[0]?.id) === "Number 39: Utopia" && c.length > 1)!;
  expect(key).toMatch(/^e|m/);
  expect(stack.slice(1).map((c) => nameOf(c.id)).sort()).toEqual(["Alexandrite Dragon", "Gemini Elf"]);
  await d.toBattle(); await d.act(0, "Attack", "Number 39: Utopia");
  await d.until(0, "Number 39: Utopia"); await d.pick(0, "Number 39: Utopia"); await d.settle();
  await d.pick(0, "Gemini Elf"); await d.settle(); // what to detach
  expect(d.s.life[1]).toBe(8000);
  expect(d.at(0, "grave")).toHaveLength(1);
});

test("Synchro and Link: the right materials, and Links only go to the Extra Monster Zone", async () => {
  const d = await duel(["Junk Synchron", "Speed Warrior", "Gemini Elf"], [], { extra: ["Junk Warrior", "Link Spider"] });
  await d.act(0, "Normal Summon", "Speed Warrior"); await d.end(); await d.end();
  await d.act(0, "Normal Summon", "Junk Synchron"); await d.settle();
  if (d.s.ask?.kind !== "turn") await d.go(d.s.ask?.none ? [] : [1]);
  await d.settle();
  await d.act(0, "Special Summon", "Junk Warrior");
  while (d.s.ask?.kind === "cards" && !d.s.ask.none?.startsWith("Don't")) await d.go(d.s.ask.none === "Done" ? [] : [d.s.ask.picks.findIndex((p) => !p.chosen)]);
  await d.settle();
  expect(d.monsters(0)).toEqual(["Junk Warrior"]);
  expect([...d.at(0, "grave")].sort()).toEqual(["Junk Synchron", "Speed Warrior"]);
  await d.end(); await d.end();
  await d.act(0, "Normal Summon", "Gemini Elf"); await d.settle();
  await d.go([d.find((p) => p.id === idOf("Link Spider") && p.label === "Special Summon")]);
  while (d.s.ask?.kind === "cards") await d.go(d.s.ask.none === "Done" ? [] : [0]);
  if (d.s.ask?.kind === "zones") { expect(d.s.ask.picks.map((p) => p.zone).every((z) => z === "e1" || z === "e2")).toBe(true); await d.go([0]); }
  await d.settle();
  expect([...d.at(0, "e1"), ...d.at(0, "e2")]).toContain("Link Spider");
});

test("an attack is replayed when a monster appears", async () => {
  const d = await duel(["Scapegoat"], ["Gemini Elf"]);
  await d.act(0, "Set", "Scapegoat"); await d.end();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.toBattle();
  await d.act(1, "Attack", "Gemini Elf"); await d.until(0, "Scapegoat"); await d.pick(0, "Scapegoat"); await d.settle();
  expect(d.what).toContain("replay");
  expect(d.monsters(0)).toHaveLength(4);
});

test("Magician of Faith gets a Spell back when it is attacked", async () => {
  const d = await duel(["Magician of Faith", "Pot of Greed"], ["Gemini Elf"], { classic: true });
  await d.act(0, "Activate", "Pot of Greed"); await d.act(0, "Set", "Magician of Faith"); await d.end();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.toBattle(); await d.act(1, "Attack", "Gemini Elf"); await d.settle();
  if (d.s.ask?.by === 0) await d.pick(0, "Pot of Greed");
  await d.settle();
  expect(d.at(0, "hand")).toContain("Pot of Greed");
  expect(d.at(0, "grave")).toEqual(["Magician of Faith"]);
});

test("the end: too many cards in hand, an empty Deck, and Exodia", async () => {
  const d = await duel([], []);
  await d.end();
  await d.go([d.find((p) => p.end === true)]); // six cards are allowed
  await d.settle();
  expect(d.at(1, "hand")).toHaveLength(6);
  await d.end();
  await d.go([d.find((p) => p.end === true)]); await d.settle();
  expect(d.what).toMatch(/^1 cards ".*discard/i);
  const empty = await duel([], [], { deck: 6 });
  await empty.end(); // the other player draws their last card
  await empty.end(); // and so does this one
  expect(empty.s.winner).toBeNull();
  await empty.end();
  expect(empty.s.winner).toBe(0);
  const exodia = await duel(["Exodia the Forbidden One", "Left Arm of the Forbidden One", "Right Arm of the Forbidden One", "Left Leg of the Forbidden One", "Right Leg of the Forbidden One"], []);
  expect(exodia.s.winner).toBe(0);
  expect(exodia.log.at(-1)).toContain("wins");
});

test("only the player who is asked sees the question, and nobody sees the other's cards", async () => {
  const d = await duel(["Mirror Force"], []);
  await d.act(0, "Set", "Mirror Force"); await d.settle();
  expect(duelView(d.s, [0], 0).ask).not.toBeNull();
  for (const seats of [[1], []] as Seat[][]) {
    const view = duelView(d.s, seats, 0);
    expect(view).toMatchObject({ ask: null, asked: 0 });
    expect(JSON.stringify(view)).not.toContain(String(idOf("Mirror Force")));
  }
});

test("a question to respond names the effects, and a player can stop being asked for the rest of a turn", async () => {
  const start = () => duel(["Ash Blossom & Joyous Spring"], ["Pot of Greed", "Pot of Greed", "Gemini Elf"]);
  const d = await start();
  await d.end();
  await d.act(1, "Activate", "Pot of Greed"); await d.until(0, "Ash Blossom & Joyous Spring");
  expect(d.s.ask).toMatchObject({ by: 0, when: "respond" });
  expect(d.s.ask!.picks).toMatchObject([{ id: idOf("Ash Blossom & Joyous Spring"), zone: "0:hand", nth: 0 }]);
  expect(d.s.chain).toMatchObject([{ by: 1, id: idOf("Pot of Greed"), at: expect.stringMatching(/^1:s/) }]);
  expect(duelView(d.s, [], 0).chain).toHaveLength(1); // everyone sees it
  await d.pick(0, "Ash Blossom & Joyous Spring"); await d.settle();
  expect(d.s.chain).toEqual([]);

  const quiet = await start();
  await quiet.end();
  quiet.s.quiet = [2, 0];
  await quiet.act(1, "Activate", "Pot of Greed");
  expect(quiet.s.ask).toMatchObject({ by: 1, kind: "turn" }); // nobody was asked, and it resolved
  expect([duelView(quiet.s, [0], 0).quiet, duelView(quiet.s, [1], 0).quiet]).toEqual([true, undefined]);

  // What happened is told without cards this player may not know.
  expect(seenBy({ by: 1, text: "draws %", ids: [5], only: 1 }, [0])).toEqual({ by: 1, text: "draws %", count: 1 });
});

test("going to the End Phase asks its player for effects, and ending the turn does as they set", async () => {
  const start = async () => { const d = await duel(["Scapegoat"], []); d.respond = ["off", "off"]; return d; };
  const d = await start();
  await d.go([d.find((p) => p.phase === 5)]);
  expect(d.s).toMatchObject({ turn: 1, phase: 5, ask: { by: 0, when: "respond", text: "End Phase: activate something?" } });
  await d.pick(0, "Scapegoat");
  while (d.s.ask?.kind === "zones" || d.s.ask?.text === "Battle position") await d.go([0]);
  expect(d.monsters(0)).toHaveLength(4);
  expect(d.s.turn).toBe(2);

  const passed = await start();
  await passed.go([passed.find((p) => p.phase === 5)]); await passed.go([]);
  expect(passed.s.turn).toBe(2); // asked only once

  const ended = await start();
  await ended.go([ended.find((p) => p.end === true)]);
  expect(ended.s.turn).toBe(2);
});

test("a question that comes from a change of phase says so", async () => {
  const d = await duel(["Scapegoat"], ["Exiled Force"]);
  await d.act(0, "Set", "Scapegoat"); await d.end();
  const heard: string[] = [];
  const pass = async () => { for (; d.s.ask?.none === "Pass"; await d.go([])) heard.push(d.s.ask.text); };
  await pass();
  await d.go([d.find((p) => p.id === idOf("Exiled Force") && p.label === "Normal Summon")]); await d.go([0]); await pass();
  await d.go([d.find((p) => p.phase === 3)]); await pass();
  await d.go([d.find((p) => p.phase === 4)]); await pass();
  await d.go([d.find((p) => p.phase === 5)]); await pass();
  const say = (moment: string) => `${moment}: activate something?`;
  expect([...new Set(heard)]).toEqual(["Respond?", say("Main Phase 1 is ending"), say("Battle Phase begins"), say("Battle Phase is ending"), say("Main Phase 2 is ending"), say("End Phase"), say("Draw Phase"), say("Standby Phase")]);
});

test("a chain says once that it resolves, and negated cards are marked for as long as they are", async () => {
  const d = await duel(["Effect Veiler", "Ash Blossom & Joyous Spring"], ["Exiled Force", "Pot of Greed"]);
  await d.end();
  await d.act(1, "Normal Summon", "Exiled Force"); await d.until(0, "Effect Veiler"); await d.pick(0, "Effect Veiler");
  if (d.s.ask?.by === 0 && d.s.ask.kind === "cards" && !d.s.ask.none) await d.pick(0, "Exiled Force");
  await d.settle();
  const force = () => duelView(d.s, [], 0).zones[Object.keys(d.s.zones).find((key) => d.s.zones[key][0]?.id === idOf("Exiled Force"))!].cards[0];
  expect(force().off).toBe(true);
  const from = d.s.logged;
  await d.act(1, "Activate", "Pot of Greed"); await d.until(0, "Ash Blossom & Joyous Spring"); await d.pick(0, "Ash Blossom & Joyous Spring"); await d.settle();
  const effects = d.s.log.filter((e) => e.n > from).flatMap((e) => (e.effect && ["resolve", "negated"].includes(e.effect.do) ? [[e.effect.do, nameOf(e.ids?.[0])]] : []));
  expect(effects).toEqual([["resolve", "Ash Blossom & Joyous Spring"], ["negated", "Pot of Greed"]]);
  await d.end();
  expect(force().off).toBeUndefined();
});

test("the chain tells what an effect targets, and a set card stays a secret", async () => {
  const d = await duel(["Mystical Space Typhoon"], ["Mirror Force", "Mirror Force", "Mystical Space Typhoon"]);
  await d.end();
  await d.act(1, "Set", "Mirror Force"); await d.settle();
  await d.act(1, "Set", "Mystical Space Typhoon"); await d.settle();
  await d.end();
  await d.act(0, "Activate", "Mystical Space Typhoon");
  if (d.s.ask?.by === 0 && d.s.ask.picks.length === 2) await d.go([d.s.ask.picks.findIndex((p) => d.s.zones[p.zone!][0].id === idOf("Mirror Force"))]);
  await d.until(1, "Mystical Space Typhoon");
  const target = Object.entries(d.s.zones).flatMap(([key, list]) => (/^1:s/.test(key) ? list : [])).find((c) => c.id === idOf("Mirror Force"))!;
  expect(d.s.chain).toMatchObject([{ by: 0, on: [target.uid] }]);
  expect(JSON.stringify(duelView(d.s, [0], 0).chain)).not.toContain(String(idOf("Mirror Force")));
});

test("a choice that has to add up: exact totals, cards that count as two numbers, and none too many", () => {
  const exact = { of: 8, atLeast: false, must: [[1]], values: [[4], [3], [7, 3], [5]] };
  expect([[], [0], [0, 1], [2], [2, 0], [2, 1], [0, 1, 2]].map((picks) => addsUp(exact, picks))).toEqual([false, false, true, true, true, false, false]);
  const atLeast = { of: 8, atLeast: true, must: [], values: [[4], [4], [8], [1]] };
  expect([[0], [0, 1], [2], [2, 3], [0, 1, 3]].map((picks) => addsUp(atLeast, picks))).toEqual([false, true, true, false, false]);
});

test("cards known from earlier duels keep their rules when the memory of files is emptied", async () => {
  const read: RuleLibrary = { ...library, read: async (names) => new Map(names.map((name) => [name, `body of ${name}`])) };
  await new Rules(99).load(read, ["kept", ...Array.from({ length: 7000 }, (_, i) => `other ${i}`)]);
  const rules = new Rules(99);
  await rules.load(read, ["kept", "new"]);
  expect([rules.file("kept"), rules.file("new")]).toEqual(["body of kept", "body of new"]);
});

test("texts of cards with a low number are found, and other numbers don't ask for files", async () => {
  const read: RuleLibrary = { ...library, read: async (names) => new Map(names.map((name) => [name, JSON.stringify({ strings: ["Discard", "Set"] })])) };
  const rules = new Rules(98);
  await rules.load(read, ["card:2511"]); // Labrynth Cooclock
  expect(rules.text((2511n << 20n) | 1n)).toBe("Set");
  expect([rules.text(89_631_139n), rules.incomplete]).toEqual(["", false]); // a card, not a text
});

test("a duel played again from its answers leaves the engine exactly as it was", async () => {
  const d = await duel(["Gemini Elf", "Summoned Skull"], ["Gemini Elf"]);
  await d.act(0, "Normal Summon", "Gemini Elf"); await d.end();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.end();
  const memory = (answers: string[]) => withEngine({ ...d.game, answers }, library, (engine) => Buffer.from((engine as unknown as { core: Record<symbol, { module: { HEAPU8: Uint8Array } }> }).core[OcgCoreInternal].module.HEAPU8));
  const live = await memory(d.game.answers);
  expect((await memory([])).equals(live)).toBe(false); // begins again
  expect((await memory(d.game.answers)).equals(live)).toBe(true);
});

test("two Double Spells in a Graveyard don't ask each other forever if they can be used", async () => {
  const d = await duel(["Double Spell", "Monster Reborn", "Monster Reborn"], ["Double Spell", "Double Spell"], { classic: true });
  await d.end(); await d.end();
  for (let i = 0; i < 2; i++) {
    await d.end();
    await d.go([d.find((p) => p.end === true)]); await d.settle();
    await d.pick(1, "Double Spell"); await d.settle(); // seven cards in hand are too many
  }
  expect(d.at(1, "grave")).toEqual(["Double Spell", "Double Spell"]);
  expect(d.s.ask).toMatchObject({ by: 0, kind: "turn" });
  expect(d.can(0, "Double Spell")).toEqual(["Set"]); // nothing real to copy
});

test("Firebird (GOAT) grows when a face-up Winged Beast of its side is destroyed by battle", async () => {
  const d = await duel(["Kurama", "Firebird (GOAT)"], ["Gemini Elf"], { classic: true });
  await d.act(0, "Normal Summon", "Kurama"); await d.end();
  await d.act(1, "Normal Summon", "Gemini Elf"); await d.end();
  await d.act(0, "Normal Summon", "Firebird (GOAT)"); await d.end();
  await d.toBattle();
  await d.act(1, "Attack", "Gemini Elf"); // the first target: Kurama
  await d.settle();
  expect(d.at(0, "grave")).toContain("Kurama");
  expect(d.s.zones["0:m2"][0].stats?.[0]).toBe(1500);
});
