import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { games } from "@/games";
import { ygo } from "@/games/ygo";
import { buildCatalog, missingTokens, type YgoproCard } from "@/games/ygo/catalog";
import { parseErrata, textOn } from "@/games/ygo/errata";
import { addPrintedTexts, parseLimits } from "@/games/ygo/formats";
import { PICTURES } from "@/games/ygo/icons";
import { csv, ydk, ydke } from "@/games/ygo/lists";
import type { TcgProduct } from "@/games/tcgplayer";
import { newDecks } from "@/games/ygo/popular";
import type { RuleCard } from "@/games/ygo/rules";

const card = (id: number, name: string, codes: string[] = [], more: Partial<YgoproCard> = {}): YgoproCard => ({
  id, name, humanReadableCardType: "Effect Monster", frameType: "effect", desc: "Text", race: "Dragon", attribute: "DARK", typeline: ["Dragon", "Effect"],
  atk: -1, def: 0, level: 8, card_sets: codes.map((set_code) => ({ set_code })),
  card_images: [{ id, image_url: "full", image_url_small: "small" }], ...more,
});
const product = (name: string, number: string, rarity = "Common"): TcgProduct =>
  ({ productId: 1, name, number, rarity, url: "", setName: "Set", released: true, prices: {} });

const source = [
  card(1, "Raigeki", ["LOB-EN053"]),
  card(2, "Mariña, Princess of Sunflowers"),
  card(3, "Hero Flash!!", ["OLD-EN001"]),
  card(4, "H.E.R.O. Flash!", ["BLZD-EN068"]),
  card(5, "Shaddoll Example", ["BLGG-EN022"]),
  card(6, "Harpie Lady 1", [], { misc_info: [{ treated_as: "Harpie Lady" }] }),
  card(7, "Twin A", ["TWIN-EN001"]),
  card(8, "Twin B", ["TWIN-EN001"]),
];
const match = (p: TcgProduct) => {
  const { printings: [found] } = buildCatalog(source, [p]);
  return found && [found.cardExternalId, found.label];
};

test("TCGplayer products find their card", () => {
  expect(match(product("Raigeki", "LOB-EN053"))).toEqual(["1", null]);
  expect(match(product("Raigeki (Alternate Art) (Secret Rare)", "X-1", "Secret Rare"))).toEqual(["1", "Alternate Art"]);
  expect(match(product("Raigeki - LC06-EN002", "LC06-EN002"))).toEqual(["1", null]);
  expect(match(product("Marina, Princess of Sunflowers", "SESL-EN053"))).toEqual(["2", null]);
  expect(match(product("H.E.R.O. Flash!", "BLZD-EN068"))).toEqual(["4", null]); // same letters, the code decides
  expect(match(product("El Shaddoll Mistyped", "BLGG-EN022"))).toEqual(["5", null]); // only the code matches
});

test("unclear products are reported, not guessed", () => {
  const { printings, unmatched } = buildCatalog(source, [product("Token: Kaiba", "N/A"), product("Twin", "TWIN-EN001")]);
  expect(printings).toEqual([]);
  expect(unmatched).toHaveLength(2);
});

test("a card sold in English is in the TCG, even if YGOPRODeck says it isn't", () => {
  const formats = (p: TcgProduct) => Object.keys(buildCatalog([card(1, "Trap Holic", [], { misc_info: [{ formats: ["OCG"] }] })], [p]).cards[0].formats);
  expect(formats(product("Trap Holic", "DUAD-EN078"))).toEqual(["tcg", "genesys", "ocg"]);
  expect(formats(product("Trap Holic", "MRD-060"))).toContain("tcg");
  for (const code of ["WJMP-JP018", "SS02-ENCS1"]) expect(formats(product("Trap Holic", code))).toEqual(["ocg"]);
  expect(formats({ ...product("Trap Holic", "NEW-EN001"), released: false })).toEqual(["ocg"]);
});

test("a card has every archetype in its name, and those its text gives it", () => {
  const cards = [
    card(1, "Toon World"), card(2, "Perfect Toon World"), card(3, "Cartoon Shade"), card(4, "Toon Skull", [], { desc: 'This card is always treated as an "Archfiend" card.' }),
    card(5, "Toon Guard", [], { desc: '(This card is not treated as a "Toon" card.)' }), card(6, "Blue-Eyes Toon", [], { archetype: "Blue-Eyes" }),
    card(7, "Old Rat", [], { archetype: "Recolored counterpart" }), card(9, "Magician of Faith"), card(10, "Oafdragon Magician", [], { archetype: "Magician", desc: 'Add 1 "Magician" monster.' }),
    card(8, "Search", [], { desc: 'Add 1 “Toon” monster, or 1 "Toon World".', archetype: "Helper" }),
  ];
  const found = Object.fromEntries(buildCatalog(cards, []).cards.map((c) => [c.name, c.attributes.archetypes]));
  expect(found).toEqual({
    "Toon World": ["Toon"], "Perfect Toon World": ["Toon"], "Cartoon Shade": [], "Toon Skull": ["Archfiend", "Toon"],
    "Toon Guard": [], "Blue-Eyes Toon": ["Blue-Eyes", "Toon"], "Old Rat": [], "Magician of Faith": [], "Oafdragon Magician": ["Magician"], Search: ["Helper"],
  });
});

test("the backup banlist fills in only what YGOPRODeck leaves out", () => {
  const tcg = (banlist_info: YgoproCard["banlist_info"]) =>
    buildCatalog([card(1, "X", [], { banlist_info, misc_info: [{ formats: ["TCG"] }] })], [], undefined, undefined, { tcg: new Map([["1", 0]]), ocg: new Map() }).cards[0].formats.tcg.limit;
  expect(tcg(undefined)).toBe(0);
  expect(tcg({ ban_tcg: "Limited" })).toBe(1);
});

test("cards that count as another share its copy key", () => {
  expect(buildCatalog(source, []).cards.find((c) => c.externalId === "6")?.copyKey).toBe("Harpie Lady");
});

test("every registered game can describe the cards it produces", () => {
  const [ygo] = games;
  const { attributes } = buildCatalog(source, []).cards[0];
  expect(ygo.describe(attributes)).toMatchObject({
    typeLine: "Dragon Effect Monster",
    stats: expect.arrayContaining([{ label: "ATK", value: "?" }, { label: "Level", value: "8" }]),
  });
  expect(new Set(games.map((g) => g.id)).size).toBe(games.length);
});

test("YDK files from other apps are read, and written back", () => {
  const file = "#created by someone\r\n#main\r\n14558127\r\n00102380\r\n14558127\r\n#extra\r\n\r\n!side\r\n1";
  const list = { main: ["14558127", "102380", "14558127"], extra: [], side: ["1"] };
  expect(ydk.parse(file)).toEqual(list);
  expect(ydk.parse(ydk.write(list))).toEqual(list);
  expect(ydk.parse("14558127")).toBeNull();
});

test("YDKE links are read and written", () => {
  // 14558127 is 0x00DE23AF, stored low byte first: AF 23 DE 00.
  expect(ydke.write({ main: ["14558127"] })).toBe("ydke://ryPeAA==!!!");
  expect(ydke.parse("  ydke://ryPeAA==!!ryPeAA==!\n")).toEqual({ main: ["14558127"], extra: [], side: ["14558127"] });
  const big = { main: ["501000007", "101201056"], extra: ["1"], side: [] };
  expect(ydke.parse(ydke.write(big))).toEqual(big);
  expect(ydke.parse("https://example.com")).toBeNull();
});

test("cube lists are read from CSV", () => {
  const rows = `91231901,"""A"" Cell, Recombination",Quick-Play Spell,1\n652362,"Alien Ammonite",Tuner Effect Monster,3\r\n00018318,Plain,Trap,2\n`;
  const want = { main: ["91231901", "652362", "652362", "652362", "18318", "18318"] };
  expect(csv.parse(rows)).toEqual(want);
  expect(csv.parse(`\uFEFFid,name,type,quantity\n${rows}`)).toEqual(want);
  expect(csv.parse(`${rows}not a card\n`)).toBeNull(); // rather nothing than a list with holes
  for (const text of ["", "id,name,type,quantity", "#main\n1\n", "ydke://ryPeAA==!!!", "1,a,b,100000000"]) expect(csv.parse(text)).toBeNull();
});

test("cards know their deck zone, their other passcodes and a clean type", () => {
  const [ygo] = games;
  const make = (more: Partial<YgoproCard>) => buildCatalog([card(1, "X", [], more)], []).cards[0];
  const zone = (frameType: string) => ygo.zoneOf(make({ frameType }).attributes);
  expect(["effect", "ritual_pendulum", "spell", "link", "fusion_pendulum", "token", "skill"].map(zone))
    .toEqual(["main", "main", "main", "extra", "extra", null, null]);
  expect(make({ card_images: [1, 2].map((id) => ({ id, image_url: "", image_url_small: "" })), misc_info: [{ beta_id: 900 }] }).listIds)
    .toEqual(["1", "2", "900"]);
  expect(ygo.describe(make({ attribute: null, race: "Normal", humanReadableCardType: "Normal Spell" }).attributes).typeLine).toBe("Normal Spell");
});

test("each format plays exactly one version of a card", () => {
  const all = { misc_info: [{ formats: ["TCG", "OCG", "Edison"], genesys_points: 7 }] };
  const cards = [
    card(7391448, "Goyo Guardian", [], { ...all, frameType: "synchro", banlist_info: { ban_ocg: "Limited" } }),
    card(5, "Changed Later", [], all),
    card(6, "Link", [], { ...all, frameType: "link" }),
    card(72989439, "Black Luster Soldier - Envoy of the Beginning", [], { ...all, banlist_info: { ban_tcg: "Forbidden" } }),
    card(29071332, "Armory Arm", [], all),
    card(8, "Token", [], { ...all, frameType: "token" }),
  ];
  const old = [
    { id: "511002994", of: "7391448", name: "Goyo Guardian (Pre-Errata)", text: "Old" },
    { id: "501", of: "5", name: "Changed Later (Pre-Errata)", text: "Older" },
    { id: "502", of: "5", name: "Changed Later (Pre-Errata)", text: "Older" },
  ];
  const goat = parseLimits("#[x]\n!2005.4 GOAT\n$whitelist\n501 1 --Changed Later\n502 1\n00000006 3 --Link\n");
  const rules = Object.fromEntries(buildCatalog(cards, [], goat, old).cards.map((c) => [c.externalId, c.formats]));
  expect(rules["7391448"]).toEqual({ tcg: { limit: 3 }, genesys: { limit: 3, points: 7 }, ocg: { limit: 1 } });
  expect(rules["511002994"]).toEqual({ edison: { limit: 1 } });
  expect(rules["5"].edison).toEqual({ limit: 3 });
  expect(rules["501"]).toEqual({ goat: { limit: 1 } });
  expect(rules["502"]).toBeUndefined();
  expect(rules["6"].genesys).toBeUndefined();
  expect(rules["6"].goat).toEqual({ limit: 3 });
  expect(rules["72989439"]).toMatchObject({ tcg: { limit: 0 }, edison: { limit: 0 } });
  expect(rules["29071332"].edison.note).toContain("differently");
  expect(rules["8"]).toEqual({});
});

test("cards show the right icons, and every icon has a picture", () => {
  const show = (more: Partial<YgoproCard>) => {
    const { attributes } = buildCatalog([card(1, "X", [], more)], []).cards[0];
    return ygo.describe(attributes).icons.map((i) => `${i.text} ${i.src.split("/").at(-1)}`);
  };
  expect(show({ race: "Sea Serpent", level: 7, typeline: ["Sea Serpent", "Tuner", "Effect"] }))
    .toEqual(["DARK attribute-dark.svg", "Level 7 level.svg", "Sea Serpent type-sea-serpent.svg", "Tuner ability-tuner.svg"]);
  expect(show({ frameType: "xyz", level: 4 })).toContain("Rank 4 rank.svg");
  expect(show({ frameType: "link", level: null, linkval: 3 })).toContain("Link 3 link.svg");
  expect(show({ race: "Never Seen" }).join()).not.toContain("never");
  const spell = { attribute: undefined, typeline: undefined, level: null, frameType: "spell" };
  expect(show({ ...spell, race: "Quick-Play", humanReadableCardType: "Quick-Play Spell" })).toEqual(["Quick-Play Spell spell-quick-play.svg"]);
  expect(show({ ...spell, frameType: "trap", race: "Normal", humanReadableCardType: "Normal Trap" })).toEqual(["Normal Trap trap-normal.svg"]);

  const files = new Set(readdirSync("public/icons/ygo"));
  const wanted = Object.entries(PICTURES).flatMap(([group, values]) => values.map((v) => `${group}-${v.toLowerCase().replace(/[^a-z]+/g, "-")}.svg`));
  expect([...wanted, "level.svg", "rank.svg", "link.svg"].filter((f) => !files.has(f))).toEqual([]);
});

test("flags are guessed from the card text", () => {
  const guess = (desc: string, more: Partial<YgoproCard> = {}) =>
    ygo.suggestFlags(buildCatalog([card(1, "X", [], { desc, ...more })], []).cards[0].attributes);
  const spell = { attribute: undefined, typeline: undefined, atk: null, def: null, level: null, frameType: "spell", race: "Normal", humanReadableCardType: "Normal Spell" };
  expect(guess("When a card or effect is activated that includes any of these effects (Quick Effect): You can discard this card; negate that effect.")[0]).toBe("Hand trap");
  expect(guess("During your opponent's Main Phase (Quick Effect): You can send this card from your hand to the GY; negate its effects.")[0]).toBe("Hand trap");
  expect(guess("(Quick Effect): You can target 1 monster your opponent controls; destroy it.")).not.toContain("Hand trap");
  expect(guess("Destroy all monsters your opponent controls.", spell)).toEqual(["Board breaker"]);
  expect(guess("Destroy all monsters on your opponent's side of the field.", spell)).toEqual(["Board breaker"]);
  expect(guess("Target 1 Spell/Trap on the field; destroy it.", spell)).toEqual(["Removal"]);
  expect(guess("Negate the effects of all face-up monsters on the field.", { ...spell, frameType: "trap", race: "Continuous" })).toEqual(["Floodgate"]);
  expect(guess("If this card is Normal Summoned: You can add 1 Dragon monster from your Deck to your hand.", { level: 4 })).toEqual(["1 card starter", "Searcher"]);
  expect(guess("Draw 2 cards.", spell)).toEqual(["Draw"]);
  expect(guess("Just a story.", { frameType: "normal", typeline: ["Dragon", "Normal"] })).toEqual(["Brick"]);

  // Every guess is one of the flags people can also pick by hand.
  const source = readFileSync("src/games/ygo/flags.ts", "utf8");
  const guesses = [...source.matchAll(/^ {4}\["([^"]+)", /gm)].map((m) => m[1]);
  expect(guesses.length).toBeGreaterThan(10);
  expect(guesses.filter((g) => !ygo.deck.flags.some((group) => group.flags.includes(g)))).toEqual([]);
});

test("the deck list is read page by page, only as far as the first deck that is known", async () => {
  const deck = (n: number) => ({ deckNum: String(n), main_deck: `["${n}","${n}","7"]`, extra_deck: null, deck_name: "x" });
  const pages: Record<number, unknown> = { 0: [deck(9), deck(8)], 20: [deck(8), deck(7)], 40: [deck(6)], 60: [] };
  const asked: number[] = [];
  const page = async (offset: number) => { asked.push(offset); return pages[offset]; };
  const all = await newDecks([], page);
  expect(all.map((d) => d.n)).toEqual([9, 8, 7, 6]);
  expect(all[0].cards).toEqual(["9", "7"]);
  expect(asked.splice(0)).toEqual([0, 20, 40, 60]);
  expect((await newDecks(all.slice(2), page, 3)).map((d) => d.n)).toEqual([9, 8, 7]);
  expect(asked).toEqual([0, 20]);
  await expect(newDecks([], async () => ({ error: "changed" }))).rejects.toThrow();
});

test("old formats show the text a card had in their time", () => {
  const wiki = `{{Navigation}}\n\n== English ==\n{{Errata table\n| lore0  = <del>move</del> 1 [[Fiend|monster]]<br />to '''your''' hand\n| cap0   = [[MRD-069]]<br />[[Metal Raiders]]\n
| lore1  = add 1 monster to your hand\n| cap1   = [[RP01-EN036]]<br />[[Retro Pack]]\n\n| lore2  = select 1 monster\n| cap2   = [[MRD-069]]<br />''[[Legendary Collection]]''\n
| lore3  = Add 1 monster: once per turn\n| cap3   = [[DPRP-EN038]]\n| lore4 = {{Broken}}\n}}\n\n== Japanese ==\n{{Errata table|lang=ja\n| lore0 = x\n}}`;
  const prints = parseErrata(wiki);
  expect(prints.map((p) => p.text)).toEqual(["move 1 monster\nto your hand", "add 1 monster to your hand", "select 1 monster", "Add 1 monster: once per turn"]);
  const days = new Map([["MRD", "2002-06-26"], ["RP01", "2008-07-08"], ["DPRP", "2016-09-16"]]);
  expect(textOn(prints, "2005-09-30", days)).toBe(prints[0].text); // the third is a later reprint with an old number
  expect(textOn(prints, "2010-05-10", days)).toBe(prints[2].text);
  expect(textOn([], "2010-05-10", days)).toBeNull();
  expect(parseErrata("== Japanese ==\n| lore0 = x")).toEqual([]);

  const { cards } = buildCatalog([card(29071332, "Armory Arm", [], { desc: "Today", misc_info: [{ formats: ["TCG", "Edison"] }] })], []);
  addPrintedTexts(cards, new Map([["29071332", "Armory Arm"]]), new Map([["Armory Arm", prints]]), days);
  expect(cards[0].formats.edison).toMatchObject({ limit: 3, text: prints[2].text, note: expect.not.stringContaining("today") });
  expect(cards[0].formats.tcg.text).toBeUndefined();
});

test("tokens YGOPRODeck leaves out come from Project Ignis", () => {
  const rule = (code: number, name: string, alias = 0, type = 0x4011) => ({ code, name, alias, type, race: "8388608" }) as RuleCard; // a Wyrm
  const known = { id: 5, card_images: [{ id: 5 }, { id: 6 }] } as YgoproCard;
  const found = missingTokens([known], [rule(5, "Sheep Token"), rule(6, "Sheep Token"), rule(7, "Swordsoul Token"), rule(8, "Swordsoul Token", 7), rule(9, "Command Duel 1"), rule(10, "Not a Token", 0, 0x21)]);
  expect(found.map((c) => [c.id, c.race])).toEqual([[7, "Wyrm"]]);
  expect(buildCatalog(found, []).cards[0]).toMatchObject({ name: "Swordsoul Token", formats: {}, attributes: { frame: "token", kind: "Other" } });
});

test("only monsters have a monster type to count", () => {
  const { cards } = buildCatalog([card(1, "Some Dragon"), card(2, "Some Spell", [], { frameType: "spell", humanReadableCardType: "Normal Spell", race: "Normal", attribute: undefined })], []);
  expect(cards.map((c) => ygo.traitsOf(c.attributes).race)).toEqual([["Dragon"], undefined]);
});
