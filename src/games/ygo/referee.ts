import { randomInt } from "node:crypto";
import {
  cardMatchesOpcode, OcgHintType, OcgLocation as L, type OcgMessage, OcgMessageType as M, type OcgOpCode, OcgPhase as P, OcgPosition as Pos, type OcgResponse, OcgResponseType as R, SelectBattleCMDAction as Battle,
  SelectIdleCMDAction as Idle,
} from "ocgcore-wasm";
import { addsUp, type ChainLink, type Ask, type AskAnswer, type AskPick, type DuelCard, type DuelState, isOver, keyOf, type LogEntry, other, type Respond, type Seat, type Total } from "@/core/duel-rules";
import { UserError } from "@/core/errors";
import type { Referee, RuledGame, RuleLibrary } from "../types";
import { board } from "./duel";
import { BadAnswer, type Engine, type Rules, withEngine, writeAnswer } from "./engine";
import { loadRules } from "./rules";

// Turns what the duel engine says into the app's table, log and questions, and answers back into what the engine expects.
// Where the rules leave a choice of words or behaviour, this follows EDOPro.

type Team = 0 | 1;
interface Spot { controller: number; location: number; sequence: number; overlay_sequence?: number }
type Question = OcgMessage;

const MAX_LOG = 300;
const REASON = {
  destroy: 0x1, release: 0x2, material: 0x8, battle: 0x20, cost: 0x80, rule: 0x400, discard: 0x4000, draw: 0x2000000, summon: 0x10, spsummon: 0x800,
};
/** The engine's text for a single Trigger Effect that can be activated. */
const TRIGGERS = 221n;
const PHASES = new Map<number, number>([[P.DRAW, 0], [P.STANDBY, 1], [P.MAIN1, 2], [P.BATTLE_START, 3], [P.BATTLE_STEP, 3], [P.DAMAGE, 3], [P.DAMAGE_CAL, 3], [P.BATTLE, 3], [P.MAIN2, 4], [P.END, 5]]);
/** Going there differs from ending the turn: its player is asked for effects, even if they set not to be. */
const END = 5;
const PILES = new Map<number, "deck" | "hand" | "grave" | "banished" | "extra">([[L.DECK, "deck"], [L.HAND, "hand"], [L.GRAVE, "grave"], [L.REMOVED, "banished"], [L.EXTRA, "extra"]]);
/** The bit in a card's status that says its effects are negated, and the bits of its type that say it has some. */
const [NEGATED, WITH_EFFECT] = [0x1, 0x2 | 0x4 | 0x20];
const FACE_DOWN_SET = 201; // "No card or effect can be activated right now", used here only as a guard against empty texts
const isUp = (position: number) => (position & Pos.FACEUP) !== 0;
const isTurned = (position: number) => (position & Pos.DEFENSE) !== 0;
const bits = (mask: number | bigint) => { const out: bigint[] = []; for (let bit = 1n, rest = BigInt(mask); rest; bit <<= 1n) if (rest & bit) { out.push(bit); rest &= ~bit; } return out; };

/** Which of its card's texts names an effect. General texts have small numbers. */
const nthOf = (description: bigint) => (description < 10_000n ? null : Number(description & 0xfffffn));

/** The table while the engine's messages are carried out on it. */
class Play {
  readonly states: DuelState[] = [];
  /** What lies under each card. It follows the card wherever it goes, until each is moved by itself. */
  private under = new Map<number, DuelCard[]>();
  readonly chain: ChainLink[];
  private hint: [bigint, bigint] = [0n, 0n];
  /** Set cards changed places, and only the engine knows which is where. */
  private mixed = false;
  /** A card put into a zone, until the next message tells why. */
  private placed: { by: Seat; id: number; key: string; from: string; up: boolean } | null = null;

  constructor(public s: DuelState, private first: Seat, private rules: Rules, private ids: Map<string, number>) {
    for (const [uid, cards] of Object.entries(s.under ?? {})) this.under.set(Number(uid), cards);
    delete s.under;
    this.chain = s.chain ??= [];
    for (const [key, cards] of Object.entries(s.zones)) {
      if (this.isPile(key) || cards.length < 2) continue;
      this.under.set(cards[0].uid, cards.slice(1));
      s.zones[key] = [cards[0]];
    }
  }

  seat = (team: number): Seat => (team === 0 ? this.first : other(this.first));
  team = (seat: Seat): Team => (seat === this.first ? 0 : 1);
  private isPile = (key: string) => [...PILES.values()].some((pile) => key.endsWith(`:${pile}`));
  nameOf = (code: number) => this.rules.card(code)?.name ?? "a card";
  /** The app's id of a card. 0 if it doesn't have it, which shows as a card without a picture. */
  idOf = (code: number) => { const card = this.rules.card(code); return this.ids.get(card?.as ?? String(code)) ?? (this.wanted.add(card?.as ?? String(code)), 0); };
  readonly wanted = new Set<string>();

  key({ controller, location, sequence }: Spot): string {
    const seat = this.seat(controller);
    const pile = PILES.get(location);
    if (pile) return keyOf(seat, pile);
    if (location === L.MZONE) return sequence < 5 ? keyOf(seat, `m${sequence + 1}`) : (sequence === 5) === (seat === 0) ? "e1" : "e2";
    return keyOf(seat, sequence < 5 ? `s${sequence + 1}` : sequence === 5 ? "field" : sequence === 6 ? "s1" : "s5");
  }
  /** Piles are kept with the top card first, except for hands. The engine counts from the bottom. */
  private index = (key: string, sequence: number, length: number) => (key.endsWith(":hand") || !this.isPile(key) ? (this.isPile(key) ? sequence : 0) : length - 1 - sequence);
  cardAt(spot: Spot): DuelCard | undefined {
    const key = this.key(spot);
    const cards = this.s.zones[key] ?? [];
    const card = cards[this.index(key, spot.sequence, cards.length)];
    return spot.overlay_sequence === undefined || !card ? card : this.under.get(card.uid)?.[spot.overlay_sequence];
  }

  log(by: Seat, text: string, more: Partial<LogEntry> = {}) {
    this.s.log.push({ n: ++this.s.logged, by, text, ...more });
    if (this.s.log.length > MAX_LOG) this.s.log.shift();
    this.states.push(this.done());
  }
  /** Adds a card to the last line if that one says the same about others. */
  private group(by: Seat, text: string, id: number, only?: LogEntry["only"], effect?: LogEntry["effect"]) {
    const last = this.s.log.at(-1);
    if (last && last.by === by && last.text === text && last.only === only && last.n > this.from && last.ids && text.includes("%")) {
      last.ids = [...last.ids, id];
      this.states.pop();
      this.states.push(this.done());
    } else this.log(by, text, { ids: [id], only, effect });
  }
  private from = 0;
  /** Lines before this moment aren't added to. */
  settle() { this.from = this.s.logged; }

  /** The table as the rest of the app knows it, with everything in its zone. */
  done(ask: Ask | null = null): DuelState {
    const s = structuredClone(this.s);
    const loose = new Map([...this.under].filter(([, cards]) => cards.length));
    for (const [key, cards] of Object.entries(s.zones)) {
      if (this.isPile(key) || !cards[0]) continue;
      s.zones[key] = [cards[0], ...structuredClone(loose.get(cards[0].uid) ?? [])];
      loose.delete(cards[0].uid);
    }
    if (loose.size) s.under = Object.fromEntries(structuredClone([...loose]));
    s.ask = ask;
    return s;
  }

  private take(spot: Spot): DuelCard | null {
    const key = this.key(spot);
    const cards = this.s.zones[key] ?? [];
    const at = this.index(key, spot.sequence, cards.length);
    const card = cards[at];
    if (!card) return null;
    if (spot.overlay_sequence !== undefined) return this.under.get(card.uid)?.splice(spot.overlay_sequence, 1)[0] ?? null;
    cards.splice(at, 1);
    if (!cards.length && !this.isPile(key)) delete this.s.zones[key];
    return card;
  }
  private put(card: DuelCard, spot: Spot & { position: number }) {
    const key = this.key(spot);
    if (spot.overlay_sequence !== undefined) {
      const top = this.cardAt({ ...spot, overlay_sequence: undefined });
      if (!top) return;
      const cards = this.under.get(top.uid) ?? [];
      cards.splice(spot.overlay_sequence, 0, { ...card, up: true, turned: false, counters: 0, stats: undefined });
      this.under.set(top.uid, cards);
      return;
    }
    const inPlay = !this.isPile(key);
    const landed: DuelCard = { ...card, by: this.seat(spot.controller), up: isUp(spot.position), turned: inPlay && spot.location === L.MZONE && isTurned(spot.position) };
    if (!inPlay) { landed.counters = 0; delete landed.stats; delete landed.off; }
    if (key.endsWith(":hand") || key.endsWith(":deck")) landed.up = false;
    const cards = (this.s.zones[key] ??= []);
    if (!inPlay) cards.splice(Math.max(0, this.index(key, spot.sequence, cards.length + 1)), 0, landed);
    else this.s.zones[key] = [landed];
  }

  private zoneName(key: string) {
    const id = key.split(":").at(-1)!;
    return id === "hand" ? "hand" : id in board.piles ? board.piles[id as "deck"].name : board.slots.find((slot) => slot.id === id)?.name.replace(/ \d$/, "") ?? "field";
  }

  private move(m: Extract<OcgMessage, { type: typeof M.MOVE }>) {
    const { from, to, reason } = m;
    const created = !from.location;
    const fromKey = created ? null : this.key(from);
    const code = m.card;
    const id = code ? this.idOf(code) : 0;
    const owner = this.seat((created ? to : from).controller);
    const card = created ? { uid: this.s.nextUid++, id, owner, by: owner, home: "deck" as const, token: true, up: true, turned: false, counters: 0 } : this.take(from);
    if (!card) return;
    if (id) card.id = id;
    const wasUp = !created && (card.up || from.overlay_sequence !== undefined);
    if (to.location) this.put(card, to);
    const by = card.by;
    if (!to.location) { this.group(by, "removes % from the field", card.id); return; }
    const toKey = this.key(to);
    const pile = PILES.get(to.location);
    if (to.overlay_sequence !== undefined) { this.group(by, "attaches % as material", card.id); return; }
    if (!pile) {
      if (created || PILES.has(from.location)) this.placed = { by: this.seat(to.controller), id: card.id, key: toKey, from: created ? "" : this.zoneName(fromKey!), up: isUp(to.position) };
      else this.log(this.seat(to.controller), from.controller === to.controller ? `moves % to the ${this.zoneName(toKey)}` : "takes control of %", { ids: [card.id], ...(!card.up && { only: this.seat(to.controller) }) });
      return;
    }
    const where = from.overlay_sequence !== undefined ? "from under a monster" : `from the ${this.zoneName(fromKey!)}`;
    const why = (reason & REASON.destroy ? (reason & REASON.battle ? ", destroyed by battle" : ", destroyed") : "") + (card.owner !== by ? `, which belongs to @${card.owner}` : "");
    if (pile === "deck" && from.location === L.DECK) { this.group(by, `puts % on ${to.sequence ? "top" : "the bottom"} of the Deck`, card.id, this.seat(to.controller)); return; }
    const isPublic = wasUp && from.location !== L.HAND || pile === "grave" || (pile === "banished" && isUp(to.position)) || (pile === "extra" && isUp(to.position));
    const name = this.zoneName(toKey);
    const text = reason & REASON.discard ? "discards %"
      : reason & REASON.release && pile === "grave" ? "Tributes %"
        : reason & REASON.material ? (pile === "grave" ? "uses % as material" : `uses % as material and puts it in the ${name}`)
          : pile === "hand" ? (from.location === L.DECK ? "adds % from the Deck to the hand" : `returns % ${where} to the hand`)
            : pile === "banished" ? `banishes % ${where}${isUp(to.position) ? "" : ", face-down"}`
              : pile === "deck" || pile === "extra" ? `returns % ${where} to the ${name}`
                : from.location === L.REMOVED ? "returns % to the Graveyard" : reason & REASON.destroy ? `loses % ${where}` : `sends % ${where} to the Graveyard`;
    this.group(by, text + why, card.id, isPublic ? undefined : this.seat(to.controller), pile === "hand" ? { do: "draw" } : undefined);
  }

  private renumber(key: string, codes?: number[]) {
    const old = [...(this.s.zones[key] ?? [])];
    this.s.zones[key] = codes
      ? codes.map((code) => { const id = this.idOf(code); const at = Math.max(0, old.findIndex((c) => c.id === id)); return { ...old.splice(at, 1)[0], id, uid: this.s.nextUid++ }; })
      : old.map((card) => ({ ...card, uid: this.s.nextUid++ }));
  }

  /** Carries out one message. */
  read(m: OcgMessage) {
    const { s } = this;
    const { placed } = this;
    if (placed) {
      this.placed = null;
      const told: OcgMessage["type"][] = [M.SUMMONING, M.SPSUMMONING, M.SET, M.CHAINING];
      if (!told.includes(m.type)) this.log(placed.by, `puts %${placed.from && ` from the ${placed.from}`} in the ${this.zoneName(placed.key)}`, { ids: [placed.id], ...(!placed.up && { only: placed.by }) });
    }
    const place = (spot: Spot) => this.key(spot);
    const seen = (spot: Spot, code = 0) => { const card = this.cardAt(spot); return { ids: [code ? this.idOf(code) : card?.id ?? 0], at: place(spot), card }; };
    switch (m.type) {
      case M.HINT: {
        const by = this.seat(m.player);
        if (m.hint_type === OcgHintType.SELECTMSG) this.hint[m.player as Team] = m.hint;
        else if (m.hint_type === OcgHintType.OPSELECTED) { const text = this.rules.text(m.hint); if (text) this.log(by, `chooses: ${text}`); }
        else if (m.hint_type === OcgHintType.CODE) this.log(by, "names %", { ids: [this.idOf(Number(m.hint))] });
        else if (m.hint_type === OcgHintType.NUMBER) this.log(by, `chooses ${m.hint}`);
        else if (m.hint_type === OcgHintType.RACE) this.log(by, `chooses ${bits(m.hint).map((b) => this.race(b)).join(", ")}`);
        else if (m.hint_type === OcgHintType.ATTRIB) this.log(by, `chooses ${bits(m.hint).map((b) => this.attribute(b)).join(", ")}`);
        return;
      }
      case M.NEW_TURN: {
        s.turn++;
        s.active = this.seat(m.player);
        s.started = true;
        s.phase = 0;
        s.shown = null;
        s.thinking = [false, false];
        this.settle();
        this.log(s.active, `starts turn ${s.turn}`);
        return;
      }
      case M.NEW_PHASE:
        s.phase = PHASES.get(m.phase) ?? s.phase;
        s.doing = null;
        this.settle();
        return;
      case M.DRAW: {
        const by = this.seat(m.player);
        const ids: number[] = [];
        for (const { code } of m.drawn) {
          const card = s.zones[keyOf(by, "deck")].shift();
          if (!card) continue;
          if (code) card.id = this.idOf(code);
          s.zones[keyOf(by, "hand")].push({ ...card, up: false });
          ids.push(card.id);
        }
        this.log(by, "draws %", { ids, only: by, effect: { do: "draw" } });
        return;
      }
      case M.MOVE: this.move(m); return;
      case M.POS_CHANGE: {
        const card = this.cardAt(m);
        if (!card) return;
        const before = card.up;
        card.up = isUp(m.position);
        card.turned = m.location === L.MZONE && isTurned(m.position);
        if (m.code) card.id = this.idOf(m.code);
        if (m.location !== L.MZONE) return; // a set card that is activated, which the next message tells
        const position = board.positions[Number(card.turned)];
        this.log(this.seat(m.controller), before && !card.up ? "turns % face-down" : !before && card.up ? `flips % face-up in ${position}` : `changes % to ${position}`, { ids: [card.id], ...(!before && !card.up && { only: this.seat(m.controller) }) });
        return;
      }
      case M.SET: { const { ids } = seen(m); this.log(this.seat(m.controller), "Sets %", { ids, only: this.seat(m.controller) }); return; }
      case M.SUMMONING: this.log(this.seat(m.controller), "Normal Summons %", { ids: seen(m, m.code).ids, effect: { do: "activate" } }); return;
      case M.SPSUMMONING: this.log(this.seat(m.controller), `Special Summons %${!isUp(m.position) ? " face-down" : isTurned(m.position) ? " in Defense Position" : ""}`, { ids: seen(m, m.code).ids, ...(!isUp(m.position) && { only: this.seat(m.controller) }), effect: { do: "activate" } }); return;
      case M.FLIPSUMMONING: {
        const card = this.cardAt(m);
        if (card) { card.up = true; card.turned = false; }
        this.log(this.seat(m.controller), "Flip Summons %", { ids: seen(m, m.code).ids, effect: { do: "activate" } });
        return;
      }
      case M.SWAP: {
        const [a, b] = [this.take(m.card1), this.take(m.card2)];
        if (a) this.put(a, { ...m.card2, position: m.card1.position });
        if (b) this.put(b, { ...m.card1, position: m.card2.position });
        if (a && b) this.log(this.seat(m.card1.controller), a.up && b.up ? "swaps % and %" : "swaps two cards", { ids: a.up && b.up ? [a.id, b.id] : [] });
        return;
      }
      case M.SHUFFLE_DECK: { const by = this.seat(m.player); this.renumber(keyOf(by, "deck")); this.log(by, "shuffles their Deck", { effect: { do: "shuffle", at: keyOf(by, "deck") } }); return; }
      case M.SHUFFLE_HAND: this.renumber(keyOf(this.seat(m.player), "hand"), m.cards); return;
      case M.SHUFFLE_EXTRA: {
        const key = keyOf(this.seat(m.player), "extra");
        // Face-up cards stay on top. Only those the message leaves out count as such.
        const up = s.zones[key].filter((c) => c.up).slice(0, s.zones[key].length - m.cards.length);
        s.zones[key] = s.zones[key].filter((c) => !up.includes(c));
        this.renumber(key, [...m.cards].reverse());
        s.zones[key].unshift(...up);
        return;
      }
      case M.SHUFFLE_SET_CARD: {
        const cards = m.cards.map(({ from }) => this.take(from));
        m.cards.forEach(({ from, to }, i) => { const card = cards[i]; if (card) this.put({ ...card, uid: s.nextUid++ }, { ...(to.location ? to : from), position: Pos.FACEDOWN_DEFENSE }); });
        this.mixed = true;
        this.log(this.seat(m.cards[0].from.controller), "shuffles their face-down cards");
        return;
      }
      case M.REVERSE_DECK: for (const seat of [0, 1] as const) s.zones[keyOf(seat, "deck")].reverse(); return;
      case M.SWAP_GRAVE_DECK: {
        const by = this.seat(m.player);
        const [deck, grave] = [s.zones[keyOf(by, "deck")], s.zones[keyOf(by, "grave")]];
        s.zones[keyOf(by, "grave")] = deck.map((c) => ({ ...c, up: true }));
        s.zones[keyOf(by, "deck")] = grave.map((c) => ({ ...c, up: false }));
        this.log(by, "swaps their Deck and Graveyard");
        return;
      }
      case M.CHAINING: {
        const { ids, at, card } = seen(m, m.code);
        const by = this.seat(m.triggering_controller);
        this.chain[m.chain_size - 1] = { by, id: ids[0], at, text: this.effectText(m.description, "") || undefined, nth: nthOf(m.description) };
        if (card && m.location === L.SZONE) card.up = isUp(m.position);
        this.settle();
        const zone = PILES.get(m.location);
        this.log(by, `activates %${zone ? ` in the ${this.zoneName(at)}` : ""}${m.chain_size > 1 ? ` as Chain Link ${m.chain_size}` : ""}`, { ids, effect: { do: "effect", at } });
        this.settle();
        return;
      }
      case M.CHAIN_SOLVING: {
        const link = this.chain[m.chain_size - 1];
        this.settle();
        if (link && !s.solving) this.log(link.by, "resolves %", { ids: [link.id], effect: { do: "resolve" } });
        s.solving = true;
        return;
      }
      case M.CHAIN_SOLVED: this.chain.length = Math.min(this.chain.length, m.chain_size - 1); return;
      case M.CHAIN_NEGATED:
      case M.CHAIN_DISABLED: { const link = this.chain[m.chain_size - 1]; if (link) { link.off = true; this.log(link.by, "has % negated", { ids: [link.id], effect: { do: "negated", at: link.at } }); } return; }
      case M.CHAIN_END: this.chain.length = 0; delete s.solving; this.settle(); return;
      case M.BECOME_TARGET: {
        const link = this.chain.at(-1);
        const by = link?.by ?? s.active;
        for (const spot of m.cards) {
          const { ids, at, card } = seen(spot);
          if (!card) continue;
          if (link) (link.on ??= []).push(card.uid);
          this.log(by, "targets %", { ids, ...(!card.up && { only: this.seat(spot.controller) }), effect: { do: "target", at, uids: [card.uid] } });
        }
        return;
      }
      case M.ADD_COUNTER:
      case M.REMOVE_COUNTER: {
        const { ids, card } = seen(m);
        if (card) this.log(this.seat(m.controller), `${m.type === M.ADD_COUNTER ? "puts" : "removes"} ${m.count} ${this.rules.strings.counter[m.counter_type] ?? "counter"}${m.count > 1 ? "s" : ""} ${m.type === M.ADD_COUNTER ? "on" : "from"} %`, { ids, ...(!card.up && { only: this.seat(m.controller) }) });
        return;
      }
      // A face-down monster can be equipped, and stays face-down.
      case M.EQUIP: { const [a, b] = [this.cardAt(m.card), this.cardAt(m.target)]; if (a && b) this.log(this.seat(m.card.controller), a.up ? "equips % to %" : "equips a face-down card to %", { ids: a.up ? [a.id, b.id] : [b.id] }); return; }
      case M.ATTACK: {
        const by = this.seat(m.card.controller);
        const [attacker, target] = [seen(m.card), m.target && seen(m.target)];
        this.settle();
        const open = target?.card?.up;
        this.log(by, !target ? "attacks directly with %" : open ? "attacks with %, target: %" : "attacks a face-down card with %", { ids: [...attacker.ids, ...(target && open ? target.ids : [])], effect: { do: "attack", at: attacker.at, to: target?.at ?? null } });
        return;
      }
      case M.ATTACK_DISABLED: this.log(s.active, "has the attack stopped"); return;
      case M.DAMAGE: this.life(m.player, -m.amount, `loses ${m.amount} ${board.lifeName}`); return;
      case M.PAY_LPCOST: this.life(m.player, -m.amount, `pays ${m.amount} ${board.lifeName}`); return;
      case M.RECOVER: this.life(m.player, m.amount, `gains ${m.amount} ${board.lifeName}`); return;
      case M.LPUPDATE: { const seat = this.seat(m.player); if (s.life[seat] !== m.lp) this.life(m.player, m.lp - s.life[seat], `has ${m.lp} ${board.lifeName} now`); return; }
      case M.TOSS_COIN: this.log(this.seat(m.player), `flips ${m.results.length === 1 ? "a coin" : "coins"}: ${m.results.map((heads) => (heads ? "heads" : "tails")).join(", ")}`); return;
      case M.TOSS_DICE: this.log(this.seat(m.player), `rolls ${m.results.length === 1 ? "a die" : "dice"}: ${m.results.join(", ")}`); return;
      case M.MISSED_EFFECT: this.log(this.seat(m.controller), "can't use %, because the time for it has passed", { ids: [this.idOf(m.code)], only: this.seat(m.controller) }); return;
      case M.CONFIRM_CARDS:
      case M.CONFIRM_DECKTOP:
      case M.CONFIRM_EXTRATOP: {
        if (!m.cards.length) return;
        const viewer = this.seat(m.player);
        // Who looks into a deck is the only one who learns what is there. Everything else is between the two who play.
        const by = this.seat(m.cards[0].controller);
        const only = m.type === M.CONFIRM_CARDS ? (m.cards.some((c) => c.location === L.DECK) ? viewer : "players" as const) : undefined;
        const ids = m.cards.map((c) => this.idOf(c.code));
        this.log(only === viewer ? viewer : by, only === viewer ? `looks at % in ${by === viewer ? "their" : `@${by}'s`} Deck` : "shows %", { ids, only, effect: { do: "show" } });
        // A question may name them to whoever saw them.
        s.shown = { n: s.logged, by: only === viewer ? viewer : by, ids, only: only && viewer, uids: m.cards.flatMap((c) => this.cardAt(c)?.uid ?? []) };
        this.states[this.states.length - 1] = this.done();
        return;
      }
      case M.DECK_TOP: { const card = s.zones[keyOf(this.seat(m.player), "deck")][m.count]; if (card && m.code && isUp(m.position)) this.log(this.seat(m.player), "has % on top of the Deck", { ids: [this.idOf(m.code)] }); return; }
      case M.WIN: {
        const why = this.rules.strings.victory[m.reason];
        if (m.player === 2) { s.draw = true; this.log(0, `and @1 play a draw${why ? `: ${why}` : ""}`); return; }
        s.winner = this.seat(m.player);
        this.log(s.winner, `wins${why ? `: ${why}` : ""}`);
        return;
      }
    }
  }
  private life(team: number, by: number, text: string) {
    const seat = this.seat(team);
    this.s.life[seat] = Math.max(0, this.s.life[seat] + by);
    this.log(seat, text);
  }
  /** Races and attributes have general texts in the order of their bits. */
  private race = (bit: bigint) => this.rules.strings.system[1020 + bit.toString(2).length - 1] ?? `Type ${bit.toString(2).length}`;
  private attribute = (bit: bigint) => this.rules.strings.system[1010 + bit.toString(2).length - 1] ?? "?";

  /** Takes over what the engine knows better: the order of the piles, positions, stats and counters. */
  sync({ life, cards: placed }: Engine["table"], check = false) {
    const { s } = this;
    for (const team of [0, 1] as const) {
      if (check && s.life[this.seat(team)] !== life[team]) throw new Error(`Life of ${this.seat(team)} is ${s.life[this.seat(team)]}, should be ${life[team]}`);
      s.life[this.seat(team)] = life[team];
    }
    for (const controller of [0, 1] as const) {
      const seat = this.seat(controller);
      for (const [location, pile] of PILES) {
        const key = keyOf(seat, pile);
        const cards = placed[controller].get(location)!.flatMap((c) => c ?? []);
        if (pile !== "hand") cards.reverse();
        const old = s.zones[key];
        const right = cards.length === old.length && (pile === "deck" || cards.every((c, i) => this.idOf(c.code!) === old[i].id));
        if (!right && check) throw new Error(`${key} is wrong: ${old.map((c) => c.id)} should be ${cards.map((c) => this.idOf(c.code!))}`);
        if (check && right && (pile === "extra" || pile === "banished" || pile === "grave")) cards.forEach((c, i) => { if (old[i].up !== isUp(c.position!)) throw new Error(`${key} has a card the wrong way up`); });
        if (right) cards.forEach((c, i) => { old[i].id = this.idOf(c.code!); if (pile === "extra" || pile === "banished") old[i].up = isUp(c.position!); });
        else {
          const rest = [...old];
          s.zones[key] = cards.map((c): DuelCard => {
            const id = this.idOf(c.code!);
            const at = rest.findIndex((x) => x.id === id);
            const known = at >= 0 ? rest.splice(at, 1)[0] : { uid: s.nextUid++, owner: seat, home: pile === "extra" ? "extra" as const : "deck" as const };
            return { ...known, id, by: seat, up: pile === "grave" || (pile !== "deck" && pile !== "hand" && isUp(c.position!)), turned: false, counters: 0 };
          });
        }
      }
      for (const location of [L.MZONE, L.SZONE]) {
        placed[controller].get(location)!.forEach((c, sequence) => {
          const key = this.key({ controller, location, sequence });
          const card = s.zones[key]?.[0];
          if (!c?.code) {
            if (card && card.by === seat && sequence < (location === L.SZONE ? 6 : 5)) { if (check) throw new Error(`${key} should be empty`); delete s.zones[key]; }
            return;
          }
          const id = this.idOf(c.code);
          if (check && ((card?.id !== id && !this.mixed) || (this.under.get(card.uid)?.length ?? 0) !== (c.overlayCards?.length ?? 0))) throw new Error(`${key} is wrong: ${card?.id}+${this.under.get(card?.uid ?? 0)?.length} should be ${id}+${c.overlayCards?.length}`);
          if (check && !this.mixed) {
            const under = (this.under.get(card.uid) ?? []).map((x) => x.id);
            const real = (c.overlayCards ?? []).map((x) => this.idOf(x));
            if (under.join() !== real.join()) throw new Error(`Under ${key} is ${under}, should be ${real}`);
            if (card.up !== isUp(c.position!) || (location === L.MZONE && card.turned !== isTurned(c.position!))) throw new Error(`${key} is in the wrong position: ${card.up} ${card.turned}, should be ${c.position}`);
          }
          const now: DuelCard = card ?? { uid: s.nextUid++, id, owner: seat, by: seat, home: "deck", up: true, turned: false, counters: 0 };
          const printed = this.rules.card(c.code);
          Object.assign(now, { id, by: seat, up: isUp(c.position!), turned: location === L.MZONE && isTurned(c.position!), counters: Object.values(c.counters ?? {}).reduce((sum, n) => sum + n, 0) });
          const stats = [c.attack !== Math.max(0, printed?.attack ?? 0) ? c.attack! : null, printed?.link_marker || c.defense === Math.max(0, printed?.defense ?? 0) ? null : c.defense!];
          if (location === L.MZONE && now.up && stats.some((x) => x !== null)) now.stats = stats; else delete now.stats;
          if (now.up && (c.status ?? 0) & NEGATED && (printed?.type ?? 0) & WITH_EFFECT) now.off = true; else delete now.off;
          s.zones[key] = [now];
        });
      }
    }
  }

  // --- Questions ---

  private title(team: number, fallback: string) {
    const hint = this.hint[team as Team];
    this.hint[team as Team] = 0n;
    if (!hint) return fallback;
    const text = hint > 10_000n && !(hint >> 20n) ? "" : this.rules.text(hint);
    // For the place of a card, the hint is the card itself.
    return text || (hint < 1n << 32n && this.rules.card(Number(hint)) ? `Choose a zone for ${this.nameOf(Number(hint))}` : fallback);
  }
  private effectText = (text: bigint, fallback: string) => (Number(text) === FACE_DOWN_SET ? fallback : this.rules.text(text) || fallback);
  private asker: Seat = 0;
  private pick(spot: Spot & { code?: number }, more: AskPick = {}): AskPick {
    const card = this.cardAt(spot);
    // The engine names every card it offers. Of the opponent's hidden ones, only those shown to this player may be told.
    const { shown } = this.s;
    const known = !card || card.up || this.seat(spot.controller) === this.asker || (shown?.uids?.includes(card.uid) && (shown.only === undefined || shown.only === this.asker));
    if (!known) return { uid: card.uid, zone: this.key(spot), ...more };
    return { id: spot.code ? this.idOf(spot.code) : card?.id, uid: card?.uid, zone: this.key(spot), ...more };
  }

  ask(q: Question, classic: boolean): Omit<Ask, "n"> | null {
    const ask = this.words(q, classic);
    if (!ask) return null;
    if (ask.kind === "turn" || ask.when) this.s.doing = null;
    const source = ask.when || ask.kind === "turn" ? undefined : ask.source ?? this.chain.at(-1)?.id ?? this.s.doing;
    return { ...ask, ...(source && { source }) };
  }
  /** The change of phase that a question comes from, if it does. In the Main and Battle Phases only the engine's timing tells. */
  private phaseChange(timing = 0) {
    if (this.chain.length) return null;
    const { name } = board.phases[this.s.phase];
    if (name === "Battle Phase") return timing & TIMING.battleStart ? `${name} begins` : timing & TIMING.battleEnd ? `${name} is ending` : null;
    return !name.startsWith("Main") ? name : timing & TIMING.mainEnd ? `${name} is ending` : null;
  }
  /** The engine's question in the app's words, or null if it isn't one for people. */
  private words(q: Question, classic: boolean): Omit<Ask, "n"> | null {
    if (!("player" in q)) return null;
    const by = this.seat(q.player);
    this.asker = by;
    const cards = (text: string, picks: AskPick[], min: number, max: number, none?: string): Omit<Ask, "n"> => ({ by, kind: "cards", text, picks, min, max, ...(none && { none }) });
    const options = (text: string, picks: AskPick[], count = 1): Omit<Ask, "n"> => ({ by, kind: "options", text, picks, min: count, max: count });
    const many = (min: number, max: number) => (max === 1 ? "a card" : min === max ? `${min} cards` : `${min || "up"} to ${max} cards`);
    const effect = (c: Spot & { code: number; description: bigint }) => this.pick(c, { label: this.effectText(c.description, "Activate"), nth: nthOf(c.description) });
    switch (q.type) {
      case M.SELECT_IDLECMD: return {
        by, kind: "turn", text: "Your move", min: 1, max: 1, picks: [
          ...q.summons.map((c) => this.pick(c, { label: "Normal Summon" })), ...q.special_summons.map((c) => this.pick(c, { label: "Special Summon" })),
          ...q.pos_changes.map((c) => this.pick(c, { label: !this.cardAt(c)?.up ? "Flip Summon" : `Change to ${board.positions[Number(!this.cardAt(c)?.turned)]}` })),
          ...q.monster_sets.map((c) => this.pick(c, { label: "Set" })), ...q.spell_sets.map((c) => this.pick(c, { label: "Set" })),
          ...q.activates.map(effect),
          ...(q.to_bp ? [{ phase: 3 }] : []), ...(q.to_ep ? [{ phase: END }, { end: true as const }] : []),
        ],
      };
      case M.SELECT_BATTLECMD: return {
        by, kind: "turn", text: "Your move", min: 1, max: 1, picks: [
          ...q.attacks.map((c) => this.pick(c, { label: "Attack" })), ...q.chains.map(effect),
          ...(q.to_m2 ? [{ phase: 4 }] : []), ...(q.to_ep ? [{ phase: END }, { end: true as const }] : []),
        ],
      };
      case M.SELECT_CHAIN: {
        const when = q.forced ? "must" : triggersNow(q) ? "trigger" : "respond";
        const change = this.phaseChange(Number(q.hint_timing) | Number(q.hint_timing_other));
        return { ...cards(change ? `${change}: ${{ must: "which first?", trigger: "trigger?", respond: "activate something?" }[when]}` : { must: "Which first?", trigger: "Trigger?", respond: "Respond?" }[when], q.selects.map(effect), 1, 1, q.forced ? undefined : "Pass"), when };
      }
      case M.SELECT_EFFECTYN: {
        // A single effect that triggers now. With several, the engine asks with SELECT_CHAIN.
        const change = this.phaseChange();
        if (q.description === TRIGGERS) return { ...cards(change ? `${change}: trigger?` : "Trigger?", [this.pick(q, { label: "Activate", nth: null })], 1, 1, "Pass"), when: "trigger" };
        const text = this.effectText(q.description, "").replace("%ls", this.nameOf(q.code)).replace("[%ls]", `the ${this.zoneName(this.key(q))}`);
        return { source: this.idOf(q.code), ...options(text || `Use the effect of ${this.nameOf(q.code)}?`, [{ label: "Yes", id: this.idOf(q.code), uid: this.cardAt(q)?.uid, zone: this.key(q), nth: nthOf(q.description) }, { label: "No" }]) };
      }
      case M.SELECT_YESNO: return options(this.effectText(q.description, "Do you want to?"), [{ label: "Yes" }, { label: "No" }]);
      case M.SELECT_OPTION: return options(this.title(q.player, "Choose one"), q.options.map((o) => ({ label: this.effectText(o, "This one") })));
      case M.SELECT_CARD: return cards(this.title(q.player, `Choose ${many(q.min, q.max)}`), q.selects.map((c) => this.pick(c)), q.min, q.max, q.can_cancel ? "Cancel" : undefined);
      case M.SELECT_TRIBUTE: {
        const double = q.selects.some((c) => c.release_param > 1);
        return cards(this.title(q.player, "Choose what to Tribute"), q.selects.map((c) => this.pick(c, c.release_param > 1 ? { label: `Counts as ${c.release_param}` } : {})), double ? 1 : q.min, q.max, q.can_cancel ? "Cancel" : undefined);
      }
      case M.SELECT_UNSELECT_CARD: return cards(this.title(q.player, "Choose a card"), [...q.select_cards.map((c) => this.pick(c)), ...q.unselect_cards.map((c) => this.pick(c, { chosen: true }))], 1, 1, q.can_finish ? "Done" : q.can_cancel ? "Cancel" : undefined);
      case M.SELECT_SUM: {
        const must = q.selects_must.reduce((sum, c) => sum + (c.amount & 0xffff), 0);
        const label = (amount: number) => [amount & 0xffff, amount >>> 16].filter(Boolean).join(" or ");
        return { total: totalOf(q), ...cards(`${this.title(q.player, "Choose cards")} (${q.select_max ? "at least" : "exactly"} ${q.amount} in total)`, q.selects.map((c) => this.pick(c, { label: label(c.amount) })), Math.max(q.min, Number(must < q.amount)), q.select_max ? q.selects.length : Math.min(Math.max(q.max, 1), q.selects.length)) };
      }
      case M.SELECT_COUNTER: return cards(`Remove ${q.count} ${this.rules.strings.counter[q.counter_type] ?? "counter"}${q.count > 1 ? "s" : ""}`, q.cards.flatMap((c) => Array.from({ length: Math.min(c.count, q.count) }, () => this.pick(c, { label: "1 counter" }))), q.count, q.count);
      case M.SELECT_PLACE:
      case M.SELECT_DISFIELD: {
        const picks = this.places(q).map((spot) => ({ zone: this.key(spot) }));
        return { by, kind: "zones", text: this.title(q.player, q.type === M.SELECT_PLACE ? "Choose a zone" : "Choose the zones that can't be used"), picks, min: q.count || 1, max: q.count || 1 };
      }
      case M.SELECT_POSITION: return options("Battle position", bits(q.positions).map((p) => ({ id: this.idOf(q.code), label: `${isUp(Number(p)) ? "" : "Face-down "}${board.positions[Number(isTurned(Number(p)))]}` })));
      case M.SORT_CARD:
      case M.SORT_CHAIN: return { ...cards(q.type === M.SORT_CHAIN ? "Choose the order of the effects, first one first" : "Choose the order of the cards, from top to bottom", q.cards.map((c) => this.pick(c)), q.cards.length, q.cards.length, "Any order"), ordered: true };
      case M.ANNOUNCE_RACE: return options(this.title(q.player, "Choose a Type"), bits(q.available).map((b) => ({ label: this.race(b) })), q.count);
      case M.ANNOUNCE_ATTRIB: return options(this.title(q.player, "Choose an Attribute"), bits(q.available).map((b) => ({ label: this.attribute(b) })), q.count);
      case M.ANNOUNCE_NUMBER: return options(this.title(q.player, "Choose a number"), q.options.map((n) => ({ label: String(n) })));
      case M.ANNOUNCE_CARD: {
        const text = this.title(q.player, "Name a card");
        const only = this.nameable(q.opcodes);
        return only.length ? cards(text, only.map((code) => ({ id: this.idOf(code), label: this.nameOf(code) })), 1, 1) : { by, kind: "name", text, picks: [], min: 0, max: 0 };
      }
      case M.ROCK_PAPER_SCISSORS: return options("Rock, paper or scissors?", ["Scissors", "Rock", "Paper"].map((label) => ({ label })));
    }
    throw new Error(`The duel asks something unknown (${M[q.type]}, ${classic}).`);
  }

  /** The cards a question lists by number, if only those can be named. */
  nameable(opcodes: OcgOpCode[]): number[] {
    const codes = [...new Set(opcodes.map(Number))].filter((n) => n > 9999 && n < 0x40000000);
    return codes.filter((code) => this.canName(code, opcodes));
  }
  canName(code: number, opcodes: OcgOpCode[]) {
    const card = this.rules.card(code);
    return card !== null && cardMatchesOpcode({ ...card, race: BigInt(card.race) } as never, opcodes);
  }

  /** The free zones in a question about places. Set bits are zones that can't be chosen. */
  places(q: { player: number; field_mask: number }) {
    return Array.from({ length: 32 }, (_, bit) => bit).filter((bit) => !((q.field_mask >>> bit) & 1)).flatMap((bit) => {
      const controller = (bit < 16 ? q.player : 1 - q.player) as Team;
      const sequence = bit % 8;
      const location = bit % 16 < 8 ? L.MZONE : L.SZONE;
      return location === L.MZONE && sequence > 6 ? [] : [{ controller, location, sequence }];
    });
  }
}

/** What a choice of picks is for the engine. */
function toResponse(q: Question, play: Play, { picks, name }: { picks: number[]; name?: number }): OcgResponse {
  const [i] = picks;
  const none = !picks.length;
  switch (q.type) {
    case M.SELECT_IDLECMD: {
      let at = i;
      const lists = [[q.summons, Idle.SELECT_SUMMON], [q.special_summons, Idle.SELECT_SPECIAL_SUMMON], [q.pos_changes, Idle.SELECT_POS_CHANGE], [q.monster_sets, Idle.SELECT_MONSTER_SET], [q.spell_sets, Idle.SELECT_SPELL_SET], [q.activates, Idle.SELECT_ACTIVATE]] as const;
      for (const [list, action] of lists) { if (at < list.length) return { type: R.SELECT_IDLECMD, action, index: at }; at -= list.length; }
      return { type: R.SELECT_IDLECMD, action: at === 0 && q.to_bp ? Idle.TO_BP : Idle.TO_EP, index: null };
    }
    case M.SELECT_BATTLECMD: {
      if (i < q.attacks.length) return { type: R.SELECT_BATTLECMD, action: Battle.SELECT_BATTLE, index: i };
      const at = i - q.attacks.length;
      if (at < q.chains.length) return { type: R.SELECT_BATTLECMD, action: Battle.SELECT_CHAIN, index: at };
      return { type: R.SELECT_BATTLECMD, action: at === q.chains.length && q.to_m2 ? Battle.TO_M2 : Battle.TO_EP, index: null };
    }
    case M.SELECT_CHAIN: return { type: R.SELECT_CHAIN, index: none ? null : i };
    case M.SELECT_EFFECTYN: return { type: R.SELECT_EFFECTYN, yes: i === 0 };
    case M.SELECT_YESNO: return { type: R.SELECT_YESNO, yes: i === 0 };
    case M.SELECT_OPTION: return { type: R.SELECT_OPTION, index: i };
    case M.SELECT_CARD: return { type: R.SELECT_CARD, indicies: none ? (q.can_cancel ? null : []) : picks };
    case M.SELECT_TRIBUTE: return { type: R.SELECT_TRIBUTE, indicies: none ? (q.can_cancel ? null : []) : picks };
    case M.SELECT_UNSELECT_CARD: return { type: R.SELECT_UNSELECT_CARD, index: none ? null : i };
    case M.SELECT_SUM: return { type: R.SELECT_SUM, indicies: picks };
    case M.SELECT_COUNTER: {
      const owners = q.cards.flatMap((c, card) => Array.from({ length: Math.min(c.count, q.count) }, () => card));
      return { type: R.SELECT_COUNTER, counters: q.cards.map((_, card) => picks.filter((p) => owners[p] === card).length) };
    }
    case M.SELECT_PLACE:
    case M.SELECT_DISFIELD: { const spots = play.places(q); return { type: q.type === M.SELECT_PLACE ? R.SELECT_PLACE : R.SELECT_DISFIELD, places: picks.map((p) => ({ player: spots[p].controller, location: spots[p].location, sequence: spots[p].sequence })) } as OcgResponse; }
    case M.SELECT_POSITION: return { type: R.SELECT_POSITION, position: Number(bits(q.positions)[i]) as never };
    case M.SORT_CARD:
    case M.SORT_CHAIN: {
      if (none) return { type: R.SORT_CARD, order: null };
      // ocgcore-wasm 0.1.7 writes the number of cards before the order, which the engine refuses. A place is written as three
      // plain numbers, so the order goes out dressed up as places. Numbers after the last card are ignored.
      const order = q.cards.map((_, card) => picks.indexOf(card));
      return { type: R.SELECT_PLACE, places: Array.from({ length: Math.ceil(order.length / 3) }, (_, i) => ({ player: order[i * 3], location: order[i * 3 + 1] ?? 0, sequence: order[i * 3 + 2] ?? 0 })) } as OcgResponse;
    }
    case M.ANNOUNCE_RACE: return { type: R.ANNOUNCE_RACE, races: picks.map((p) => bits(q.available)[p]) as never };
    case M.ANNOUNCE_ATTRIB: return { type: R.ANNOUNCE_ATTRIB, attributes: picks.map((p) => Number(bits(q.available)[p])) as never };
    case M.ANNOUNCE_NUMBER: return { type: R.ANNOUNCE_NUMBER, value: i };
    case M.ANNOUNCE_CARD: return { type: R.ANNOUNCE_CARD, card: name ?? play.nameable(q.opcodes)[i] ?? 0 };
    case M.ROCK_PAPER_SCISSORS: return { type: R.ROCK_PAPER_SCISSORS, value: (i + 1) as 1 | 2 | 3 };
  }
  throw new Error(`No answer fits ${M[q.type]}.`);
}

type Sum = Extract<Question, { type: typeof M.SELECT_SUM }>;
const amounts = (amount: number) => [amount & 0xffff, amount >>> 16].filter((n, i) => n || !i);
const totalOf = (q: Sum): Total => ({ of: q.amount, atLeast: Boolean(q.select_max), must: q.selects_must.map((c) => amounts(c.amount)), values: q.selects.map((c) => amounts(c.amount)) });

/** Says what is wrong with a choice in words. What slips through, the engine refuses. */
function checkPicks(q: Question, ask: Ask, picks: number[]) {
  if (new Set(picks).size !== picks.length || picks.some((p) => !ask.picks[p])) throw new UserError("That can't be chosen.");
  if (!picks.length && (ask.none || ask.kind === "name")) return;
  if (picks.length < ask.min || picks.length > ask.max) throw new UserError(ask.min === ask.max ? `Choose ${ask.min}.` : `Choose ${ask.min} to ${ask.max}.`);
  if (q.type === M.SELECT_TRIBUTE && picks.reduce((sum, p) => sum + (q.selects[p].release_param || 1), 0) < q.min) throw new UserError("That isn't enough to Tribute.");
  if (q.type === M.SELECT_SUM && !addsUp(totalOf(q), picks)) throw new UserError(q.select_max ? `The total has to be at least ${q.amount}, without cards that aren't needed for it.` : `The total has to be ${q.amount}.`);
}

/** Parts of TIMING_ in constant.lua. The end of the last Battle Step is where the Battle Phase starts to end. */
const TIMING = { mainEnd: 0x4, battleStart: 0x8, battleEnd: 0x10 | 0x4000000 };

/** As in EDOPro: 0x7f marks effects that trigger now, and otherwise it counts the effects that suit this moment. */
const triggersNow = (q: { spe_count: number }) => q.spe_count === 0x7f;

/** Answers without asking: when there is nothing to decide, when a player doesn't want to be asked, or when nobody is there. */
function withoutAsking(q: Question, ask: Omit<Ask, "n">, respond: Respond | "nobody"): number[] | null {
  if (q.type === M.SELECT_CHAIN && !q.forced) {
    const triggers = triggersNow(q);
    if (!q.selects.length || respond === "nobody" || (!triggers && (respond === "off" || (respond === "auto" && q.spe_count === 0)))) return [];
    return null;
  }
  if (respond === "nobody") {
    if (q.type === M.SELECT_IDLECMD || q.type === M.SELECT_BATTLECMD) return [ask.picks.length - 1]; // ends the turn, or the phase if it can't
    if (ask.none) return [];
    if (q.type === M.SELECT_EFFECTYN || q.type === M.SELECT_YESNO) return [1];
    if (q.type === M.SELECT_SUM) return firstSum(q);
    if (q.type === M.SELECT_TRIBUTE) { const picks: number[] = []; for (let sum = 0; sum < q.min; picks.push(picks.length)) sum += q.selects[picks.length].release_param || 1; return picks; }
    return Array.from({ length: ask.min }, (_, i) => i);
  }
  if (ask.kind !== "turn" && ask.kind !== "name" && !ask.none && ask.min === ask.picks.length) return ask.picks.map((_, i) => i);
  return null;
}
function firstSum(q: Sum): number[] {
  const grow = (picks: number[], from: number): number[] | null => {
    if (picks.length >= q.min && addsUp(totalOf(q), picks)) return picks;
    for (let i = from; i < q.selects.length && (q.select_max || picks.length < q.max); i++) { const found = grow([...picks, i], i + 1); if (found) return found; }
    return null;
  };
  return grow([], 0) ?? q.selects.map((_, i) => i);
}

const MAX_STEPS = 3000;

/** The app's ids of cards, by list id. They never change. */
const ids = new Map<string, number>();

export const referee: Referee = {
  loadRules,
  nobody: Array<string>(40).fill("32274490"), // Skull Servant, which does nothing

  async unknown(externalIds, library) {
    const found = await library.read([...new Set(externalIds)].map((id) => `card:${id}`));
    return [...new Set(externalIds)].filter((id) => !found.has(`card:${id}`));
  },

  async play(game: RuledGame, state: DuelState, answer: AskAnswer | null, respond: [Respond | "nobody", Respond | "nobody"], library: RuleLibrary) {
    const named = answer?.name === undefined ? undefined : Number(await library.externalId(answer.name) ?? 0);
    let wanted = new Set(game.decks.flatMap((d) => [...d.main, ...d.extra]));
    for (;;) {
      const missing = [...wanted].filter((id) => !ids.has(id));
      const found = await library.cardIds(missing);
      for (const id of missing) ids.set(id, found.get(id) ?? 0);
      const result = await withEngine(game, library, (engine, started) => {
        const play = new Play(structuredClone(state), game.first, engine.rules, ids);
        ({ wanted } = play);
        const answers: string[] = [];
        play.settle();
        if (answer && state.ask?.kind === "turn") play.s.doing = state.ask.picks[answer.picks[0]]?.id ?? null;
        if (answer && state.ask?.kind === "turn" && state.ask.picks[answer.picks[0]]?.phase === END) play.s.halt = state.turn;
        else if (answer && !answer.picks.length && state.phase === END && !state.chain?.length) delete play.s.halt;
        let messages = answer ? [] : started;
        let given: { picks: number[]; name?: number } | null = null;
        if (answer) {
          const q = engine.question;
          if (!q || !state.ask) throw new UserError("Nothing has to be decided right now.");
          checkPicks(q, state.ask, answer.picks);
          if (q.type === M.ANNOUNCE_CARD && state.ask.kind === "name") {
            const code = engine.rules.card(named ?? 0)?.code ?? 0;
            if (!play.canName(code, q.opcodes) && !engine.rules.incomplete) throw new UserError("That card can't be named here.");
            given = { picks: [], name: code };
          } else given = { picks: answer.picks };
        }
        for (let step = 0; step < MAX_STEPS; step++) {
          const asked = engine.question;
          if (given && asked) {
            const text = writeAnswer(toResponse(asked, play, given));
            try { messages = engine.answer(text); } catch (error) {
              if (error instanceof BadAnswer) throw new UserError("That can't be chosen here. Try something else.");
              throw error;
            }
            answers.push(text);
          }
          const next = engine.question;
          for (const m of messages) if (m !== next) play.read(m);
          play.sync(engine.table, process.env.NODE_ENV === "test");
          const over = isOver(play.s);
          if (!next || over) {
            if (!over) { play.s.draw = true; play.log(0, "and @1 play a draw"); }
            play.states.push(play.done());
            return { states: play.states, answers };
          }
          const ask = play.ask(next, game.classic);
          if (!ask) throw new Error(`The duel waits for ${M[next.type]}.`);
          const auto = next.type === M.ROCK_PAPER_SCISSORS ? [randomInt(3)] : withoutAsking(next, ask, respond[ask.by] === "nobody" ? "nobody" : play.s.phase === END && play.s.halt === play.s.turn && ask.by === play.s.active ? "on" : play.s.quiet?.[ask.by] === play.s.turn ? "off" : respond[ask.by]);
          if (auto === null) {
            play.states.push(play.done({ ...ask, n: game.answers.length + answers.length + 1 }));
            return { states: play.states, answers };
          }
          given = { picks: auto, ...(ask.kind === "name" && { name: 89631139 }) }; // nobody names Blue-Eyes White Dragon
        }
        throw new Error("The duel doesn't come to an end.");
      });
      if (!wanted.size) return result;
      // There are cards nobody had in their deck, such as tokens. This is done again with their ids, from where the game was.
    }
  },
};
