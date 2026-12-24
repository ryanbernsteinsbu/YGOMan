import type { DraftEvent } from "@/core/draft-events";
import type { AskAnswer, DuelState, Respond, Seat } from "@/core/duel-rules";
import type { ZodType } from "zod";

export interface CatalogCard<Attrs> {
  externalId: string;
  name: string;
  copyKey: string;
  attributes: Attrs;
  /** Every id this card has in deck lists, preferred one first. */
  listIds: string[];
  /** The externalId of today's card, which is its own unless this is an old text version. */
  family: string;
  formats: Record<string, FormatRule>;
  imageUrl: string | null;
  thumbUrl: string | null;
}

/** What one format says about one card. */
export interface FormatRule {
  /** Most copies in a deck. 0 is forbidden. */
  limit: number;
  /** What each copy costs, in formats with points. */
  points?: number;
  /** What the card said then, if that isn't what it says today. */
  text?: string;
  note?: string;
}

export interface CatalogPrinting {
  cardExternalId: string;
  productId: number;
  code: string;
  setName: string;
  variant: string;
  label: string | null;
  url: string;
  prices: Record<string, number | null>;
}

export interface Catalog<Attrs> {
  cards: CatalogCard<Attrs>[];
  printings: CatalogPrinting[];
  /** Products that matched no card, for the import report. */
  unmatched: string[];
}

export interface CardFacts {
  typeLine: string;
  stats: { label: string; value: string }[];
  text: string;
  icons: CardIcon[];
}

/** A picture for one fact about a card. */
export interface CardIcon {
  /** A file under public/icons/<game>/. */
  src: string;
  /** What it shows, such as "Attribute". It replaces the stat with that label where both would show. */
  name: string;
  text: string;
  /** Written on the picture, for levels. */
  count?: number;
}

/** The deckbuilder's settings for a game. Plain data, because the browser gets it too. */
export interface DeckSettings {
  /** The first one is the default. */
  formats: { id: string; name: string; pointCap?: number }[];
  /** `any` zones take every card; the others only take cards whose zoneOf is their id. */
  zones: { id: string; name: string; min: number; max: number; any?: boolean }[];
  /** The kinds of card counted at the top. */
  groups: { id: string; name: string; color: string }[];
  filters: DeckFilter[];
  flags: { name: string; flags: string[] }[];
  handSize: number;
  /** What a draft counts about your cards. `of` names the cards a trait applies to, and `tag` shows it on each card. */
  traits: { id: string; name: string; of: string; tag?: boolean; colors?: Record<string, string> }[];
  /** Set by settingsFor, not by games. Cubes and drafted decks have no banlist, copy limits or points. */
  kind?: "cube" | "drafted";
}

/** A search filter on one of the card's attributes. */
export type DeckFilter = {
  id: string;
  label: string;
  field: string;
  /** Only shown while these other filters have one of these values. */
  when?: Record<string, string[]>;
  /** Hidden while these other filters have one of these values. */
  unless?: Record<string, string[]>;
} & (
  | { kind: "choice"; options: string[] }
  /** The attribute is a list, and a card must have all the chosen values. */
  | { kind: "tags"; options: string[] }
  | { kind: "range" }
);

/** Cards by zone, as a deck list holds them: one id per copy. */
export type CardList = Record<string, string[]>;

export interface ListFormat {
  id: string;
  name: string;
  /** File extension, or null for text that is copied and pasted. */
  extension: string | null;
  /** Returns null if the text isn't in this format. */
  parse(text: string): CardList | null;
  /** Left out for formats that can only be read. */
  write?(list: CardList): string;
}

/** One way to put a card on the table. Plain data, like the rest of the board. */
export interface DuelPlay {
  name: string;
  icon: "summon" | "attack" | "defense" | "set" | "stack" | "link" | "activate" | "scale" | "place";
  /** For the log. % is the card. */
  log: string;
  /** Which cards it is offered for, by the groups and parts the game's groupOf gives. */
  groups: string[];
  parts?: string[];
  notParts?: string[];
  /** Where the card may come from. Left out: anywhere. */
  from?: string[];
  /** The kinds of zones it may use. */
  slots: string[];
  /** Goes on top of a card in play, which becomes its material. */
  onto?: boolean;
  /** Playing it this way activates it, which has a sound. */
  activates?: boolean;
  up: boolean;
  turned: boolean;
}

/** The table two people play on. Places are given as their owner sees them; the other side is the mirror image. */
export interface DuelBoard {
  life: number;
  lifeName: string;
  /** Cards each player starts with. */
  hand: number;
  phases: { name: string; short: string }[];
  columns: number;
  rows: number;
  piles: Record<"deck" | "extra" | "grave" | "banished", { name: string; col: number; row: number }>;
  /** Zones for single cards. Both players can use the shared ones. */
  slots: { id: string; name: string; kind: string; col: number; row: number; shared?: boolean }[];
  /** What an upright and a turned card are called. Only `turns` kinds of zones have turned cards. */
  positions: [string, string];
  turns: string[];
  /** The range filters shown under a card in play, such as ATK. */
  stats: { id: string; name: string }[];
  plays: DuelPlay[];
  /** Formats with older rules: they have no shared zones, and whoever goes first draws on the first turn too. */
  classic: string[];
  /** Set by boardFor, not by games. */
  drawsFirst?: boolean;
  /** Which attribute, with which value, marks the cards that only exist in play. */
  tokens: { field: string; value: string };
  /** Cards are related when they share a value of this trait. `field` is the attribute that lists the values. */
  related: { trait: string; field: string };
}

/** A game played by the rules, as it is stored. Playing it again from the start with the same answers gives the same game. */
export interface RuledGame {
  /** Also what tells this game from others. */
  seed: string;
  /** Rules that came later aren't used. */
  release: number;
  first: Seat;
  /** The older rules, from before some parts of the board existed. */
  classic: boolean;
  /** By seat, as list ids, shuffled. */
  decks: [RuledDeck, RuledDeck];
  answers: string[];
}
export interface RuledDeck { main: string[]; extra: string[] }
export interface RuleFile { name: string; body: string }
/** Where a referee finds its rules and the ids of cards. Names that don't exist are left out. */
export interface RuleLibrary {
  read(names: string[]): Promise<Map<string, string>>;
  cardIds(externalIds: string[]): Promise<Map<string, number>>;
  /** The list id of a card, for someone who names it. */
  externalId(id: number): Promise<string | null>;
}
/** Plays a game by its rules: it knows what may be done, asks for it and carries it out. */
export interface Referee {
  /** Everything it needs to know, for the import to store. `cards` are the ones the app has. */
  loadRules(cacheDir: string, cards: { externalId: string; listIds: string[]; name: string }[]): Promise<RuleFile[]>;
  /** What someone who isn't there plays with, as list ids. */
  nobody: string[];
  /** The list ids it can't play with. */
  unknown(externalIds: string[], library: RuleLibrary): Promise<string[]>;
  /**
   * Goes on until someone has to decide something. Returns the table after each thing that happened, the last with the
   * next question, and the answers to add to the game. Without an answer it starts the game.
   */
  play(game: RuledGame, state: DuelState, answer: AskAnswer | null, respond: [Respond | "nobody", Respond | "nobody"], library: RuleLibrary): Promise<{ states: DuelState[]; answers: string[] }>;
}

/**
 * Everything the app needs to know about one game. To add a game, write a module
 * and list it in ./index.ts. Nothing else should need to change.
 */
export interface GameModule<Attrs = unknown> {
  id: string;
  name: string;
  attributes: ZodType<Attrs>;
  loadCatalog(cacheDir: string): Promise<Catalog<Attrs>>;
  /** Decks people played lately, each as the list ids of its cards. Shows which cards are played together. */
  loadDecks?(cacheDir: string): Promise<string[][]>;
  describe(attributes: Attrs): CardFacts;
  listFormats: ListFormat[];
  /** Where a card goes in a list, or null if it can't be in one. */
  zoneOf(attributes: Attrs): string | null;
  /** Which group counts this card, and its part of that group's breakdown. */
  groupOf(attributes: Attrs): { group: string; part: string } | null;
  /** The card's values for each of the deck settings' traits. Leave out traits that can't apply to it. */
  traitsOf(attributes: Attrs): Record<string, string[]>;
  /** Deck flags this card probably deserves, best first. Rough guesses are fine. */
  suggestFlags(attributes: Attrs): string[];
  deck: DeckSettings;
  /** Sudden events for drafts, and who is behind them. */
  draftEvents?: { name: string; list: DraftEvent[] };
  /** The table for playing by hand. */
  duel?: DuelBoard;
  /** Plays duels by the rules. Without it, the table is only for playing by hand. */
  referee?: () => Promise<Referee>;
}

/** Checks stored JSON before a module reads it, so callers needn't know its type. */
export const defineGame = <Attrs>(game: GameModule<Attrs>): GameModule => ({
  ...game,
  describe: (attributes) => game.describe(game.attributes.parse(attributes)),
  zoneOf: (attributes) => game.zoneOf(game.attributes.parse(attributes)),
  groupOf: (attributes) => game.groupOf(game.attributes.parse(attributes)),
  traitsOf: (attributes) => game.traitsOf(game.attributes.parse(attributes)),
  suggestFlags: (attributes) => game.suggestFlags(game.attributes.parse(attributes)),
});
