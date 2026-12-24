import { randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, pgView, primaryKey, real, serial, text, timestamp, unique, uniqueIndex,
} from "drizzle-orm/pg-core";
import { CONDITIONS } from "../core/conditions";
import type { DeckDoc, DeckKind } from "../core/deck-rules";
import type { DraftSettings, DraftState, Player } from "../core/draft-rules";
import type { DuelState, Seat, TableView } from "../core/duel-rules";
import type { Duelist } from "../core/duels";
import type { Partner } from "../core/played-with";
import type { Step } from "../core/replay-rules";
import type { RuledGame } from "../games/types";
import type { ReplayPlayer } from "../core/replays";
import type { FormatRule } from "../games/types";

const now = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// No 0/O, 1/I/L: codes are read aloud and typed by hand.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const newFriendCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

// --- Accounts. Column names follow what Better Auth expects. ---

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  friendCode: text().notNull().unique().$defaultFn(newFriendCode),
  /** When the app was last open. Only friends learn whether that is now. */
  lastSeen: timestamp({ withTimezone: true }),
  createdAt: now(),
  updatedAt: now(),
});

const userId = () => text().notNull().references(() => user.id, { onDelete: "cascade" });

export const session = pgTable("session", {
  id: text().primaryKey(),
  userId: userId(),
  token: text().notNull().unique(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  ipAddress: text(),
  userAgent: text(),
  createdAt: now(),
  updatedAt: now(),
});

export const account = pgTable("account", {
  id: text().primaryKey(),
  userId: userId(),
  accountId: text().notNull(),
  providerId: text().notNull(),
  accessToken: text(),
  refreshToken: text(),
  idToken: text(),
  accessTokenExpiresAt: timestamp({ withTimezone: true }),
  refreshTokenExpiresAt: timestamp({ withTimezone: true }),
  scope: text(),
  password: text(),
  createdAt: now(),
  updatedAt: now(),
});

export const verification = pgTable("verification", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: now(),
  updatedAt: now(),
});

export const friendship = pgTable("friendship", {
  id: serial().primaryKey(),
  requesterId: userId(),
  addresseeId: userId(),
  acceptedAt: timestamp({ withTimezone: true }),
  createdAt: now(),
}, (t) => [
  // One row per pair, whoever asked first.
  uniqueIndex("friendship_pair").on(
    sql`least(${t.requesterId}, ${t.addresseeId})`,
    sql`greatest(${t.requesterId}, ${t.addresseeId})`,
  ),
  check("friendship_not_self", sql`${t.requesterId} <> ${t.addresseeId}`),
]);

// --- Catalogue. Filled by game modules; nothing here is specific to one game. ---

export const card = pgTable("card", {
  id: serial().primaryKey(),
  game: text().notNull(),
  externalId: text().notNull(),
  name: text().notNull(),
  searchName: text().notNull(),
  /** Cards with the same key share one copy limit in a deck. */
  copyKey: text().notNull(),
  attributes: jsonb().$type<unknown>().notNull(),
  /** The module's one-line type, stored so tables can sort and filter on it. */
  typeLine: text().notNull().default(""),
  /** Every id this card has in deck lists, preferred one first. */
  listIds: text().array().notNull().default([]),
  /** The externalId of today's card. Old text versions of a card share its family. */
  family: text().notNull().default(""),
  rulesText: text().notNull().default(""),
  /** How each format treats this card. A format that's missing doesn't allow it. */
  formats: jsonb().$type<Record<string, FormatRule>>().notNull().default({}),
  /** Cheapest market price of any printing, in USD. */
  price: real(),
  imageUrl: text(),
  thumbUrl: text(),
}, (t) => [unique().on(t.game, t.externalId), index().using("gin", t.listIds), index().on(t.game, t.family)]);

/** Which cards are played in the same decks. Rebuilt by the import. */
export const playedWith = pgTable("played_with", {
  game: text().notNull(),
  /** Covers every version of the card. */
  family: text().notNull(),
  /** How many of the decks have it. */
  decks: integer().notNull(),
  partners: jsonb().$type<Partner[]>().notNull(),
}, (t) => [primaryKey({ columns: [t.game, t.family] })]);

export const printing = pgTable("printing", {
  id: serial().primaryKey(),
  cardId: integer().notNull().references(() => card.id),
  /** TCGplayer product number. Unique across games. */
  productId: integer().notNull().unique(),
  code: text().notNull(),
  setName: text().notNull(),
  /** Rarity. */
  variant: text().notNull(),
  /** Tells apart products that share a code and rarity, e.g. "Alternate Art". */
  label: text(),
  url: text().notNull(),
  /** Market price in USD by finish: "1st Edition", "Unlimited", or "Foil" in other games. */
  prices: jsonb().$type<Record<string, number | null>>().notNull(),
}, (t) => [index().on(t.cardId), index().on(t.code.op("text_pattern_ops"))]);

// --- Collections ---

export const location = pgTable("location", {
  id: serial().primaryKey(),
  userId: userId(),
  // Set once at creation, so a loop of parents can't be made.
  parentId: integer().references((): AnyPgColumn => location.id),
  name: text().notNull(),
  hidden: boolean().notNull().default(false),
}, (t) => [index().on(t.userId)]);

/** Each location with its full path. `hidden` is true if it or any parent is hidden. */
export const locationPath = pgView("location_path", {
  id: integer().notNull(),
  userId: text().notNull(),
  path: text().notNull(),
  hidden: boolean().notNull(),
  ancestors: integer().array().notNull(),
}).as(sql`
  with recursive tree as (
    select id, user_id, name as path, hidden, array[id] as ancestors from location where parent_id is null
    union all
    select l.id, l.user_id, tree.path || ' / ' || l.name, tree.hidden or l.hidden, tree.ancestors || l.id
    from location l join tree on l.parent_id = tree.id
  )
  select id, user_id, path, hidden, ancestors from tree`);

export const condition = pgEnum("condition", CONDITIONS);

/** One row per physical card. */
export const copy = pgTable("copy", {
  id: serial().primaryKey(),
  printingId: integer().notNull().references(() => printing.id),
  finish: text().notNull(),
  condition: condition().notNull(),
  ownerId: userId(),
  /** Who has it now. Its location is one of the holder's. */
  holderId: text().notNull().references(() => user.id),
  locationId: integer().references(() => location.id),
  hidden: boolean().notNull().default(false),
  createdAt: now(),
}, (t) => [index().on(t.ownerId), index().on(t.holderId), index().on(t.printingId), index().on(t.locationId)]);

export const loanStatus = pgEnum("loan_status", [
  "requested", "approved", "active", "returned", "declined", "cancelled",
]);

/** One loan per physical card, so part of a pile can come back first. */
export const loan = pgTable("loan", {
  id: serial().primaryKey(),
  copyId: integer().notNull().references(() => copy.id, { onDelete: "cascade" }),
  borrowerId: userId(),
  status: loanStatus().notNull().default("requested"),
  dueOn: date(),
  /** Where the card goes back to. */
  fromLocationId: integer().references(() => location.id, { onDelete: "set null" }),
  createdAt: now(),
  updatedAt: now(),
}, (t) => [
  // The database itself refuses to promise one card to two people.
  uniqueIndex("loan_one_per_copy").on(t.copyId).where(sql`${t.status} in ('approved', 'active')`),
  uniqueIndex("loan_one_request").on(t.copyId, t.borrowerId).where(sql`${t.status} = 'requested'`),
  index().on(t.borrowerId),
]);

/** Cubes are stored as decks too: both are a list of cards that is edited, saved and shared the same way. */
export const deck = pgTable("deck", {
  id: serial().primaryKey(),
  userId: userId(),
  kind: text().$type<DeckKind>().notNull().default("deck"),
  game: text().notNull(),
  name: text().notNull(),
  notes: text().notNull().default(""),
  shared: boolean().notNull().default(false),
  /** The cards in order, their flags and the format. Always read and written as a whole. */
  doc: jsonb().$type<DeckDoc>().notNull(),
  /** Goes up with each save, so two open tabs can't overwrite each other. */
  version: integer().notNull().default(1),
  createdAt: now(),
  updatedAt: now(),
}, (t) => [index().on(t.userId)]);

/** A frozen copy of a deck. Anyone with the link can see it, so it holds only what its owner chose to share. */
export const sharedDeck = pgTable("shared_deck", {
  token: text().primaryKey(),
  userId: userId(),
  kind: text().$type<DeckKind>().notNull().default("deck"),
  game: text().notNull(),
  name: text().notNull(),
  doc: jsonb().$type<DeckDoc>().notNull(),
  createdAt: now(),
}, (t) => [index().on(t.userId)]);

/** Two people, or one person testing, playing with their decks by hand. Works like a draft: one row, locked and written whole. */
export const duel = pgTable("duel", {
  /** Also the link that lets people with an account join or watch. */
  token: text().primaryKey(),
  /** The link that only lets people watch, even without an account. It must not give away the other one. */
  watch: text().notNull().unique().default(sql`gen_random_uuid()::text`),
  hostId: userId(),
  game: text().notNull(),
  status: text().$type<"waiting" | "playing" | "over">().notNull().default("waiting"),
  /** The host first. Someone testing alone is in both seats. */
  players: jsonb().$type<Duelist[]>().notNull(),
  invited: text().array().notNull().default([]),
  /** Both decks have to be legal in it. null plays without a banlist. */
  format: text(),
  state: jsonb().$type<DuelState>(),
  /** The app plays it by the game's rules, and `ruled` is what it needs to play it again from the start. */
  automatic: boolean().notNull().default(false),
  ruled: jsonb().$type<RuledGame>(),
  /** Every card that everyone at the table can see now or in the log. People without an account may load pictures of these. */
  open: integer().array().notNull().default([]),
  /** Where this game is being recorded. */
  replay: text(),
  version: integer().notNull().default(1),
  /** When each player's browser last asked, in ms since 1970, by player id. */
  seen: jsonb().$type<Record<string, number>>().notNull().default({}),
  createdAt: now(),
  updatedAt: now(),
}, (t) => [index().using("gin", t.players), index().using("gin", t.invited)]);

/** What a game's referee knows: card scripts and the like. Rows are only added, so a duel keeps the rules it began with. */
export const ruleFile = pgTable("rule_file", {
  game: text().notNull(),
  name: text().notNull(),
  /** Goes up with each import that changed something. The newest one a duel may use counts. */
  release: integer().notNull(),
  body: text().notNull(),
}, (t) => [primaryKey({ columns: [t.game, t.name, t.release] })]);

/** One recorded game. It outlives its duel. */
export const replay = pgTable("replay", {
  /** Also the link that lets people watch it. */
  token: text().primaryKey(),
  game: text().notNull(),
  formats: text().array().notNull(),
  players: jsonb().$type<ReplayPlayer[]>().notNull(),
  /** The table before the first move. */
  first: jsonb().$type<TableView>().notNull(),
  /** Every card there is to see, filled in when the game ends. People without an account may load pictures of these. */
  cards: integer().array().notNull().default([]),
  /** 2 is a draw. */
  winner: integer().$type<Seat | 2>(),
  turns: integer().notNull().default(0),
  /** Players who keep it. Without any, it is deleted some days after the game. */
  savedBy: text().array().notNull().default([]),
  /** null while the game is being played. */
  endedAt: timestamp({ withTimezone: true }),
  createdAt: now(),
}, (t) => [index().using("gin", t.players), index().using("gin", t.cards)]);

/** What each move changed, one row each, so that a move never rewrites the ones before it. */
export const replayStep = pgTable("replay_step", {
  id: serial().primaryKey(),
  replay: text().notNull().references(() => replay.token, { onDelete: "cascade" }),
  step: jsonb().$type<Step>().notNull(),
}, (t) => [index().on(t.replay, t.id)]);

/** One draft session. Every change locks the row and writes it whole, so two picks can't overwrite each other. */
export const draft = pgTable("draft", {
  /** Also the link that lets people join. */
  token: text().primaryKey(),
  hostId: userId(),
  cubeId: integer().references(() => deck.id, { onDelete: "set null" }),
  game: text().notNull(),
  name: text().notNull(),
  rules: text().notNull().default(""),
  status: text().$type<"waiting" | "drafting" | "done">().notNull().default("waiting"),
  settings: jsonb().$type<DraftSettings>().notNull(),
  /** Frozen when the draft starts. Until then it follows the cube. */
  cube: jsonb().$type<DeckDoc>().notNull(),
  /** In seat order once started. */
  players: jsonb().$type<Player[]>().notNull(),
  invited: text().array().notNull().default([]),
  state: jsonb().$type<DraftState>(),
  /** Goes up with every change, so browsers can ask if there is anything new. */
  version: integer().notNull().default(1),
  /** When something has to happen without anyone doing it: a pick runs out of time. */
  due: timestamp({ withTimezone: true }),
  /** When each player's browser last asked, in ms since 1970, by player id. */
  seen: jsonb().$type<Record<string, number>>().notNull().default({}),
  createdAt: now(),
  updatedAt: now(),
}, (t) => [index().using("gin", t.players), index().using("gin", t.invited)]);
