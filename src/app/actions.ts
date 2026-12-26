"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireUser } from "@/core/auth";
import * as collection from "@/core/collection";
import { CONDITIONS } from "@/core/conditions";
import { UserError } from "@/core/errors";
import * as decks from "@/core/decks";
import { allIds, type DeckKind } from "@/core/deck-rules";
import { createDraft as openDraft, saveDraftedDeck as saveDrafted } from "@/core/drafts";
import { draftViewer } from "@/core/draft-viewer";
import { actInDuel, createDuel as openDuel } from "@/core/duels";
import * as friends from "@/core/friends";
import { type FilterParams, toFilter } from "@/core/filter-params";
import { warmImages } from "@/core/images";
import * as lists from "@/core/lists";
import * as loans from "@/core/loans";
import { saveReplay as keepReplay } from "@/core/replays";
import { db } from "@/db";

const Id = z.number().int().positive().max(2 ** 31 - 1);
const Ids = z.array(Id).min(1).max(1000);
const Name = z.string().trim().min(1, "Give it a name.").max(60, "That name is too long.");

export type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

/** Signs the caller in, checks the input, and turns expected failures into messages. */
async function run<I, T>(schema: z.ZodType<I>, input: unknown, work: (userId: string, input: I) => Promise<T>): Promise<Result<T>> {
  const { id } = await requireUser();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  try {
    const data = await work(id, parsed.data);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    if (error instanceof UserError) return { ok: false, error: error.message };
    console.error(error);
    return { ok: false, error: "Something went wrong. Nothing was changed." };
  }
}

const NewCopies = z.object({
  printingId: Id,
  finish: z.string().max(50),
  condition: z.enum(CONDITIONS),
  locationId: Id.nullable(),
  quantity: z.number().int().min(1, "Add at least one.").max(100, "Add at most 100 at a time."),
});
export const addCopies = async (input: z.infer<typeof NewCopies>) =>
  run(NewCopies, input, (me, v) => collection.addCopies(db, me, v));

const ListText = z.string().max(500_000, "That list is too long.");
export const readList = async (text: string) =>
  run(ListText, text, (_, v) => lists.readList(db, v));
export const addMany = async (items: z.infer<typeof NewCopies>[]) =>
  run(z.array(NewCopies).min(1, "Choose at least one card.").max(1000), items, (me, v) => lists.addMany(db, me, v));

const Export = z.object({
  game: z.string(),
  format: z.string(),
  copyIds: z.array(Id).max(10_000, "Select fewer cards.").optional(),
  params: z.record(z.string(), z.string()).optional(),
});
export const writeList = async (input: z.infer<typeof Export>) =>
  run(Export, input, (me, v) =>
    lists.writeList(db, me, v.copyIds ? { copyIds: v.copyIds } : toFilter(v.params as FilterParams ?? {}, me), v.game, v.format));

const Change = z.object({
  copyIds: Ids,
  condition: z.enum(CONDITIONS).optional(),
  hidden: z.boolean().optional(),
  locationId: Id.nullable().optional(),
});
export const updateCopies = async (input: z.infer<typeof Change>) =>
  run(Change, input, (me, { copyIds, ...change }) => collection.updateCopies(db, me, copyIds, change));
export const deleteCopies = async (copyIds: number[]) =>
  run(z.array(Id).min(1).max(10_000, "Select fewer cards."), copyIds, (me, ids) => collection.deleteCopies(db, me, ids));

const NewLocation = z.object({ name: Name, parentId: Id.nullable() });
export const addLocation = async (input: z.infer<typeof NewLocation>) =>
  run(NewLocation, input, (me, v) => collection.addLocation(db, me, v.name, v.parentId));
export const setLocationHidden = async (id: number, hidden: boolean) =>
  run(z.object({ id: Id, hidden: z.boolean() }), { id, hidden }, (me, v) => collection.setLocationHidden(db, me, v.id, v.hidden));
export const deleteLocation = async (id: number) => run(Id, id, (me, v) => collection.deleteLocation(db, me, v));

export const requestFriend = async (code: string) =>
  run(z.string().max(40), code, (me, v) => friends.requestFriend(db, me, v));
export const acceptFriend = async (id: number) => run(Id, id, (me, v) => friends.acceptFriend(db, me, v));
export const removeFriend = async (id: number) => run(Id, id, (me, v) => friends.removeFriend(db, me, v));
export const resetFriendCode = async () => run(z.undefined(), undefined, (me) => friends.resetFriendCode(db, me));

const DeckIds = z.array(Id).max(3000);
const Kind = z.enum(["deck", "cube", "drafted"]);
export const createDeck = async (game: string, kind: Exclude<DeckKind, "drafted"> = "deck") =>
  run(z.object({ game: z.string(), kind: Kind.exclude(["drafted"]) }), { game, kind }, (me, v) => decks.startDeck(db, me, v.game, v.kind));
export const copyDeck = async (id: number) => run(Id, id, (me, v) => decks.copyDeck(db, me, v));
export const importDeck = async (text: string, kind: DeckKind = "deck") =>
  run(z.object({ text: ListText, kind: Kind }), { text, kind }, async (me, { text: v, kind }) => {
    const { game, format, zones, unknown } = await decks.readDeckList(db, v, null);
    return { id: await decks.createDeck(db, me, game, kind === "cube" ? "Imported cube" : "Imported deck", kind, { format, pointCap: 0, zones, flags: {} }), unknown };
  });
export const deleteDeck = async (id: number) => run(Id, id, (me, v) => decks.deleteDeck(db, me, v));
export const shareDeck = async (game: string, kind: DeckKind, deck: z.input<typeof decks.DeckInput>) =>
  run(z.object({ game: z.string(), kind: Kind, deck: decks.DeckInput }), { game, kind, deck }, (me, v) => decks.shareDeck(db, me, v.game, v.kind, v.deck));
export const copySharedDeck = async (token: string) => run(z.string().max(50), token, (me, v) => decks.copySharedDeck(db, me, v));
export const readDeckList = async (text: string, format: string) =>
  run(z.object({ text: ListText, format: z.string() }), { text, format }, (_, v) => decks.readDeckList(db, v.text, v.format));
export const cardsForFormat = async (game: string, ids: number[], format: string) =>
  run(z.object({ game: z.string(), ids: DeckIds, format: z.string() }), { game, ids, format }, (_, v) => decks.cardsForFormat(db, v.game, v.ids, v.format));
export const writeDeckList = async (game: string, format: string, zones: Record<string, number[]>) =>
  run(z.object({ game: z.string(), format: z.string(), zones: z.record(z.string(), DeckIds) }), { game, format, zones },
    (_, v) => decks.writeDeckList(db, v.game, v.format, v.zones));

const LoanRequest = z.object({ copyIds: Ids, dueOn: z.iso.date().nullable() });
export const requestLoan = async (input: z.infer<typeof LoanRequest>) =>
  run(LoanRequest, input, (me, v) => loans.requestLoan(db, me, v.copyIds, v.dueOn));
export const moveLoan = async (id: number, step: loans.LoanStep) =>
  run(z.object({ id: Id, step: z.enum(loans.LOAN_STEPS) }), { id, step }, (me, v) => loans.moveLoan(db, me, v.id, v.step));

export const createDraft = async (cubeId: number) => run(Id, cubeId, async (me, v) => {
    const token = await openDraft(db, me, v);
    const cube = await decks.getDeck(db, me, v);
    if (cube) after(() => warmImages(db, allIds(cube.doc)).catch(console.error)); // nobody waits for this
    return token;
  });
const NewDuel = z.object({ deck: Id, format: z.string().max(20).nullable(), solo: z.boolean(), against: Id.nullable(), friend: z.string().max(100).nullable(), automatic: z.boolean(), stacked: z.boolean().optional() });
export const createDuel = async (input: z.infer<typeof NewDuel>) => run(NewDuel, input, async (me, v) => {
    const token = await openDuel(db, { id: me, name: (await requireUser()).name }, v);
    const picked = await Promise.all([v.deck, v.against].map((id) => (id === null ? null : decks.getDeck(db, me, id))));
    after(() => warmImages(db, picked.flatMap((deck) => (deck ? allIds(deck.doc) : []))).catch(console.error)); // nobody waits for this
    return token;
  });
export const closeDuel = async (token: string) => run(z.string().max(50), token, async (me, v) => { await actInDuel(db, { id: me, name: "" }, v, { type: "close" }); });
const SaveReplay = z.object({ token: z.string().max(50), keep: z.boolean() });
export const saveReplay = async (token: string, keep: boolean) => run(SaveReplay, { token, keep }, (me, v) => keepReplay(db, me, v.token, v.keep));
export const saveDraftedDeck = async (token: string) =>
  run(z.string().max(50), token, async (me, v) => saveDrafted(db, { ...await draftViewer(), userId: me }, v));
