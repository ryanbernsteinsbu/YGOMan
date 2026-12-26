import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { saveCatalog } from "@/core/catalog";
import { createDeck } from "@/core/decks";
import { actInDuel, createDuel, type DuelViewer, pollDuel, type RoomView } from "@/core/duels";
import { acceptFriend, getFriendCode, listFriends, requestFriend } from "@/core/friends";
import { framesOf } from "@/core/replay-rules";
import { getReplay } from "@/core/replays";
import { latestRelease, libraryOf, saveRules } from "@/core/rule-files";
import { db } from "@/db";
import { card, duel, ruleFile, user } from "@/db/schema";
import { getGame } from "@/games";
import { buildCatalog, type YgoproCard } from "@/games/ygo/catalog";
import { withEngine } from "@/games/ygo/engine";

const rules = JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/ygo-rules.json.gz", import.meta.url))).toString()) as Record<string, string>;
const files = Object.entries(rules).map(([name, body]) => ({ name, body }));
const make = (id: number, name: string): YgoproCard => ({
  id, name, humanReadableCardType: "Normal Monster", frameType: "normal", desc: "", race: "Warrior", attribute: "EARTH", typeline: ["Warrior"], atk: 0, def: 0, level: 1,
  card_images: [{ id, image_url: "", image_url_small: "" }], misc_info: [{ formats: [], genesys_points: 0 }],
});
const MONSTERS = [["Skull Servant", 32274490], ["Gemini Elf", 69140098], ["Alexandrite Dragon", 43096270], ["Gene-Warped Warwolf", 69247929]] as const;
const UNKNOWN = 11111111;
let ann: DuelViewer, bob: DuelViewer, annDeck: number, bobDeck: number, strange: number;

async function person(name: string): Promise<DuelViewer> {
  const id = randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@example.com` });
  return { id, name };
}
beforeAll(async () => {
  const game = getGame("ygo");
  const product = { productId: 81_001, name: "Gemini Elf", number: "AUT-EN001", rarity: "Rare", url: "", setName: "Test", released: true, prices: { Unlimited: 2 } };
  await saveCatalog(db, game, buildCatalog([...MONSTERS.map(([name, id]) => make(id, name)), make(UNKNOWN, "Card nobody wrote rules for")], [product]));
  const id = Object.fromEntries((await db.select().from(card).where(eq(card.game, "ygo"))).map((c) => [c.externalId, c.id]));
  const doc = (main: number[]) => ({ format: "tcg", pointCap: 0, flags: {}, zones: { main, extra: [], side: [] } });
  [ann, bob] = [await person("Ann"), await person("Bob")];
  await requestFriend(db, ann.id, await getFriendCode(db, bob.id));
  await acceptFriend(db, bob.id, (await listFriends(db, bob.id)).incoming[0].friendshipId);
  const main = Array.from({ length: 40 }, (_, i) => id[MONSTERS[i % 4][1]]);
  annDeck = await createDeck(db, ann.id, "ygo", "Ann's", "deck", doc(main));
  bobDeck = await createDeck(db, bob.id, "ygo", "Bob's", "deck", doc(main));
  strange = await createDeck(db, ann.id, "ygo", "Strange", "deck", doc([...main, id[UNKNOWN]]));
});
const view = async (table: string, who: DuelViewer | null, after = 0) => (await pollDuel(db, who, table, null, after)) as RoomView;

test("an automatic duel between friends: only legal moves, only from whoever is asked, and it survives a restart", async () => {
  const start = { deck: annDeck, format: null, solo: false, against: null, friend: bob.id, automatic: true };
  await expect(createDuel(db, ann, start)).rejects.toThrow("haven't been loaded");
  expect(await saveRules(db, getGame("ygo"), files)).toBe(files.length);
  expect(await saveRules(db, getGame("ygo"), files)).toBe(0); // nothing changed
  await expect(createDuel(db, ann, { ...start, deck: strange })).rejects.toThrow("Card nobody wrote rules for");

  const table = await createDuel(db, ann, start);
  await actInDuel(db, bob, table, { type: "join" });
  await actInDuel(db, bob, table, { type: "deck", deck: bobDeck });
  for (const who of [ann, bob]) await actInDuel(db, who, table, { type: "ready", ready: true });
  const chooser = (await view(table, ann)).table!.chooser;
  const [first, second] = chooser === 0 ? [ann, bob] : [bob, ann];
  await actInDuel(db, first, table, { type: "move", as: chooser, move: { do: "first", first: true } });

  const open = (await view(table, first)).table!;
  expect(open).toMatchObject({ turn: 1, active: chooser, asked: chooser, ask: { kind: "turn", by: chooser } });
  expect(open.zones[`${chooser}:hand`].cards).toHaveLength(5);
  const hidden = await view(table, second);
  expect(hidden.table).toMatchObject({ asked: chooser, ask: null });
  expect(hidden.table!.zones[`${chooser}:hand`].cards.every((c) => c.id === null)).toBe(true);

  const { n, picks } = open.ask!;
  const summon = picks.findIndex((p) => p.label === "Normal Summon");
  const answer = { type: "answer" as const, as: chooser, n, picks: [summon] };
  await expect(actInDuel(db, second, table, answer)).rejects.toThrow("opponent's");
  await expect(actInDuel(db, first, table, { ...answer, n: n + 1 })).rejects.toThrow("moved on");
  await expect(actInDuel(db, first, table, { ...answer, picks: [999] })).rejects.toThrow("can't be chosen");
  await expect(actInDuel(db, first, table, { type: "move", as: chooser, move: { do: "life", seat: chooser, by: 1000 } as never })).rejects.toThrow();
  await actInDuel(db, first, table, answer);
  await expect(actInDuel(db, first, table, answer)).rejects.toThrow("moved on"); // twice by accident

  // New rules arrive, and the server that knew this duel is gone. It still goes on as it began.
  await saveRules(db, getGame("ygo"), [{ name: "base", body: "{}" }]);
  expect(await latestRelease(db, "ygo")).toBe(2);
  const [row] = await db.select().from(duel).where(eq(duel.token, table));
  await withEngine({ ...row.ruled!, answers: [] }, libraryOf(db, "ygo", 1), () => {}); // the one in memory is now at another point
  for (let i = 0; i < 400; i++) {
    const now = (await view(table, first)).table!.ask ?? (await view(table, second)).table!.ask;
    const who = now!.by === chooser ? first : second;
    const choice = now!.kind === "turn" ? now!.picks.findIndex((p) => p.label === "Attack") : 0;
    const end = now!.picks.length - 1;
    const discard = Array.from({ length: now!.min }, (_, x) => x);
    await actInDuel(db, who, table, { type: "answer", as: now!.by, n: now!.n, picks: now!.kind === "turn" ? [choice < 0 ? (now!.picks.findIndex((p) => p.phase === 3) + 1 || end + 1) - 1 : choice] : discard });
    if ((await view(table, ann)).status === "over") break;
  }
  const last = await view(table, ann);
  expect(last.status).toBe("over");
  expect(last.table!.life).toContain(0);
  const { replay } = last;
  const saved = await getReplay(db, replay!);
  expect(framesOf(saved!.first, saved!.steps).frames.at(-1)!.table).toMatchObject({ winner: last.table!.winner, life: last.table!.life });
  await db.delete(ruleFile).where(eq(ruleFile.release, 2));
}, 30_000);

test("testing alone: against nobody the turn comes back by itself, and another deck is played from the same seat", async () => {
  const table = await createDuel(db, ann, { deck: annDeck, format: null, solo: true, against: null, friend: null, automatic: true });
  let now = (await view(table, ann)).table!;
  if (!now.ask) { await actInDuel(db, ann, table, { type: "move", as: 0, move: { do: "first", first: true } }); now = (await view(table, ann)).table!; }
  await actInDuel(db, ann, table, { type: "answer", as: 0, n: now.ask!.n, picks: [now.ask!.picks.length - 1] });
  now = (await view(table, ann)).table!;
  expect(now).toMatchObject({ turn: 3, active: 0, ask: { by: 0, kind: "turn" } });
  await actInDuel(db, ann, table, { type: "move", as: 0, move: { do: "concede" } });
  expect((await view(table, ann)).table).toMatchObject({ winner: 1, ask: null });
});

test("testing alone with the first cards of the deck: the rules deal exactly those, in every game", async () => {
  const [first] = await db.select().from(card).where(eq(card.externalId, "32274490"));
  const [other] = await db.select().from(card).where(eq(card.externalId, "69140098"));
  const zones = { main: [...Array(5).fill(first.id), ...Array(35).fill(other.id)], extra: [], side: [] };
  const deck = await createDeck(db, ann.id, "ygo", "Stacked", "deck", { format: "tcg", pointCap: 0, flags: {}, zones });
  const table = await createDuel(db, ann, { deck, format: null, solo: true, against: null, friend: null, automatic: true, stacked: true });
  for (let game = 0; game < 2; game++) {
    await actInDuel(db, ann, table, { type: "move", as: 0, move: { do: "first", first: true } });
    expect((await view(table, ann)).table!.zones["0:hand"].cards.map((c) => c.id)).toEqual(Array(5).fill(first.id));
    await actInDuel(db, ann, table, { type: "again" });
  }
});

test("a player is told which of their cards follow today's text instead of the format's", async () => {
  const [elf] = await db.select().from(card).where(eq(card.externalId, "69140098"));
  await db.update(card).set({ formats: { ...elf.formats, tcg: { limit: 3, note: "Worked differently." } } }).where(eq(card.id, elf.id));
  const solo = await createDuel(db, ann, { deck: annDeck, format: null, solo: true, against: null, friend: null, automatic: true });
  const [row] = await db.select().from(duel).where(eq(duel.token, solo));
  expect(row.state!.log.filter((l) => l.text.includes("today's text"))).toEqual([expect.objectContaining({ by: 0, ids: [elf.id], only: 0 })]);
});
