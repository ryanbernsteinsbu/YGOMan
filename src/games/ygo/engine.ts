import createCore, { OcgDuelMode, OcgLocation as L, type OcgMessage, OcgMessageType as M, OcgProcessResult, OcgQueryFlags as Q, type OcgResponse } from "ocgcore-wasm";
import { UserError } from "@/core/errors";
import type { RuledGame, RuleLibrary } from "../types";
import { ADDITIONS, FIXES } from "./additions";
import type { RuleCard, Strings } from "./rules";

// Runs Project Ignis's duel engine. It is asked one thing at a time: here is an answer, what happens until the next question?

type Core = Awaited<ReturnType<typeof newCore>>;
const newCore = () => createCore({ sync: true });

/** The engine asked for files that nobody had read yet. They are there now, so the game has to be played again. */
class Missing extends Error {}
/** The engine doesn't take that answer. The question stands. */
export class BadAnswer extends Error {}

/** Files read so far, for all duels that use the same release. null is a file that doesn't exist. */
const files = new Map<string, string | null>();
const MAX_FILES = 6000;

export class Rules {
  private asked = new Set<string>();
  private known = new Map<string, string | null>();
  /** What went wrong in card scripts. It only counts if every file was there. */
  readonly errors: string[] = [];
  private cards = new Map<number, RuleCard | null>();
  private texts: Strings | null = null;
  constructor(private release: number) {}

  private at = (name: string) => `${this.release} ${name}`;
  async load(library: RuleLibrary, names: Iterable<string>) {
    if (files.size > MAX_FILES) files.clear();
    const all = [...new Set(names)];
    const wanted = all.filter((name) => !files.has(this.at(name)));
    const found = wanted.length ? await library.read(wanted) : new Map<string, string>();
    for (const name of all) {
      const body = files.get(this.at(name)) ?? found.get(name) ?? null;
      files.set(this.at(name), body);
      this.known.set(name, body);
    }
  }
  /** What is in a file, or null. A file nobody loaded is noted, to be loaded and tried again. */
  file(name: string): string | null {
    const body = this.known.get(name);
    if (body === undefined) this.asked.add(name);
    return body ?? null;
  }
  async loadAsked(library: RuleLibrary) { await this.load(library, this.asked); this.asked.clear(); }
  get incomplete() { return this.asked.size > 0; }

  card(code: number): RuleCard | null {
    let card = this.cards.get(code);
    if (card === undefined) {
      const body = this.file(`card:${code}`);
      if (body === null && this.incomplete) return null;
      card = body === null ? null : JSON.parse(body) as RuleCard;
      this.cards.set(code, card);
    }
    return card;
  }
  get strings(): Strings { return (this.texts ??= JSON.parse(this.file("strings") ?? '{"system":{},"victory":{},"counter":{}}')); }
  /** Texts are numbered: small numbers are general ones, the others belong to a card. */
  text(number: bigint): string {
    const n = Number(number);
    if (n < 10_000) return this.strings.system[n] ?? "";
    // Sometimes a card's own number comes instead of a text, and would point to a "card" below 100. Those don't exist, and looking one up costs a replay.
    const card = Number(number >> 20n);
    return card < 100 ? "" : this.card(card)?.strings[Number(number & 0xfffffn)] ?? "";
  }
}

/** The numbers of a random seed, which decide every coin, die and shuffle in the duel. */
const seedOf = (text: string) => text.split("-").map((part) => BigInt(`0x${part}`)) as [bigint, bigint, bigint, bigint];

const PILES = [L.DECK, L.HAND, L.GRAVE, L.REMOVED, L.EXTRA] as const;
const FIELD = [L.MZONE, L.SZONE] as const;

export class Engine {
  /** What the engine wants to know, or null once the duel is over. */
  question: OcgMessage | null = null;
  answers: string[] = [];
  /** How the engine sees the table right now. */
  table!: ReturnType<Engine["look"]>;
  /** It got an answer it didn't take, which isn't among the answers, so it may not be exactly like a duel played again. */
  spoiled = false;
  private constructor(private core: Core, private handle: NonNullable<ReturnType<Core["createDuel"]>>, readonly rules: Rules) {}

  static async start(game: RuledGame, rules: Rules): Promise<{ engine: Engine; messages: OcgMessage[] }> {
    // The scripting language mixes the clock and the place in memory into the order it goes through lists. A new core for
    // each duel, made while the clock stands still, makes the same answers lead to the same duel every time.
    const core = await newCore();
    const base = JSON.parse(rules.file("base") ?? "{}") as Record<string, string>;
    const now = Date.now;
    let handle;
    try {
      Date.now = () => 0;
      const team = { startingLP: 8000, startingDrawCount: 5, drawCountPerTurn: 1 };
      handle = core.createDuel({
        flags: game.classic ? OcgDuelMode.MODE_MR1 : OcgDuelMode.MODE_MR5, seed: seedOf(game.seed), team1: team, team2: team,
        cardReader: (code) => { const card = rules.card(code); return card && { ...card, race: BigInt(card.race) }; },
        scriptReader: (name) => { const body = base[name] ?? rules.file(name); return name in FIXES && body ? body.replace(...FIXES[name]) : body; },
        errorHandler: (_, text) => { rules.errors.push(text); },
      });
    } finally {
      Date.now = now;
    }
    if (!handle) throw new Error("The duel engine didn't start.");
    for (const name of ["constant.lua", "utility.lua"]) core.loadScript(handle, name, base[name] ?? "");
    core.loadScript(handle, "additions.lua", ADDITIONS);
    const engine = new Engine(core, handle, rules);
    // The engine's first player is whoever begins, and the last card added is the top one.
    for (const team of [0, 1] as const) {
      const deck = game.decks[team === 0 ? game.first : game.first ? 0 : 1];
      for (const [list, location] of [[deck.main, L.DECK], [deck.extra, L.EXTRA]] as const) {
        for (const id of list) core.duelNewCard(handle, { team, duelist: 0, code: rules.card(Number(id))?.code ?? 0, controller: team, location, sequence: 0, position: 8 });
      }
    }
    core.startDuel(handle);
    const messages = engine.run();
    return { engine, messages };
  }

  private run(): OcgMessage[] {
    const messages: OcgMessage[] = [];
    for (;;) {
      const status = this.core.duelProcess(this.handle);
      messages.push(...this.core.duelGetMessage(this.handle));
      if (this.rules.incomplete) throw new Missing();
      if (messages.at(-1)?.type === M.RETRY) { this.spoiled = true; throw new BadAnswer(); }
      const over = status === OcgProcessResult.END || messages.some((m) => m.type === M.WIN);
      if (!over && status !== OcgProcessResult.WAITING) continue;
      this.question = over ? null : messages.at(-1) ?? null;
      this.table = this.look();
      if (this.rules.incomplete) throw new Missing();
      return messages;
    }
  }

  answer(text: string): OcgMessage[] {
    this.core.duelSetResponse(this.handle, JSON.parse(text, (key, value) => (key === "races" ? value.map(BigInt) : value)) as OcgResponse);
    const messages = this.run();
    this.answers.push(text);
    return messages;
  }

  /**
   * Reads the whole table. Reading ATK runs card scripts, and even that changes the order in which scripts later go through
   * lists. So this is done once after every answer and always in the same way, also when a duel is played again.
   */
  private look() {
    const cardsAt = (controller: 0 | 1, location: number, flags: number) => this.core.duelQueryLocation(this.handle, { flags: flags as never, controller, location: location as never });
    const { players, chain } = this.core.duelQueryField(this.handle);
    return {
      /** The engine goes below zero, which arrives here as a huge number. */
      life: players.map((p) => Math.max(0, (p as unknown as { lp: number }).lp | 0)),
      /** The effects that wait to resolve, first one first. */
      chain,
      /** By player and place. */
      cards: ([0, 1] as const).map((controller) => new Map<number, ReturnType<typeof cardsAt>>([
        ...PILES.map((at) => [at, cardsAt(controller, at, Q.CODE | Q.POSITION)] as const),
        ...FIELD.map((at) => [at, cardsAt(controller, at, Q.CODE | Q.POSITION | Q.ATTACK | Q.DEFENSE | Q.COUNTERS | Q.OVERLAY_CARD)] as const),
      ])),
    };
  }
}

export const writeAnswer = (response: OcgResponse) => JSON.stringify(response, (_, value) => (typeof value === "bigint" ? String(value) : value));

/** Duels someone is playing right now. Without this each move would play the whole duel again, which works too but is slower. */
const running = new Map<string, Engine>();
const MAX_RUNNING = 12;

/**
 * Does something with the duel as it stands. If the engine turns out to need more files, or something breaks, the running duel
 * is dropped, and it is played again from the start.
 */
export async function withEngine<T>(game: RuledGame, library: RuleLibrary, act: (engine: Engine, started: OcgMessage[]) => T): Promise<T> {
  let engine = running.get(game.seed);
  running.delete(game.seed);
  // Another server may have gone on with this duel, or this one may have failed to save what it did.
  if (engine && (engine.answers.length > game.answers.length || engine.answers.some((a, i) => a !== game.answers[i]))) engine = undefined;
  let rules = engine?.rules;
  if (!rules) {
    rules = new Rules(game.release);
    const ids = game.decks.flatMap((d) => [...d.main, ...d.extra]);
    await rules.load(library, ["base", "strings", ...ids.map((id) => `card:${id}`)]);
    await rules.load(library, ids.map((id) => `c${rules!.card(Number(id))?.code}.lua`));
  }
  for (let tries = 0; ; tries++) {
    try {
      let started: OcgMessage[] = [];
      if (!engine) ({ engine, messages: started } = await Engine.start(game, rules));
      for (const answer of game.answers.slice(engine.answers.length)) engine.answer(answer);
      const result = act(engine, started);
      if (rules.incomplete) throw new Missing();
      if (rules.errors.length) console.error("Card scripts had trouble:", rules.errors.splice(0).join("\n"));
      if (engine.question) running.set(game.seed, engine);
      if (running.size > MAX_RUNNING) running.delete(running.keys().next().value!);
      return result;
    } catch (error) {
      // Endless loops between card scripts end like this. The duel is as it was before, so something else can be done.
      if (error instanceof WebAssembly.RuntimeError) { console.error("The duel engine crashed:", error); throw new UserError("The duel engine can't handle that move. Nothing has changed, so please choose something else."); }
      // A refused choice leaves the engine at the same question.
      if (error instanceof UserError && engine && !engine.spoiled) running.set(game.seed, engine);
      if (!(error instanceof Missing) || tries > 50) throw error;
      engine = undefined;
      rules.errors.length = 0;
      await rules.loadAsked(library);
    }
  }
}
