import type { DraftEvent, Seat, Step } from "@/core/draft-events";
import type { DeckCard } from "@/core/deck-rules";

// Pegasus mode: each of these hits everyone in the draft at once. People only ever choose an opponent, a card in
// their own deck, or a card from a few that are shown. Adding an event here is all it takes to add one.

type Test = (card: DeckCard) => boolean;
const has = (trait: string, value?: string): Test => (card) => value !== undefined && (card.traits[trait]?.includes(value) ?? false);
const [monster, spell, trap] = ["Monster", "Spell", "Trap"].map((type) => has("type", type));
const extra: Test = (card) => card.zone === "extra";
const typeOf = (card: DeckCard) => card.traits.type?.[0];
const attributeOf = (card: DeckCard) => card.traits.attribute?.[0];
const level = (card: DeckCard) => card.values.level ?? 0;
const atk = (c: Seat) => (id: number) => c.cards[id].values.atk ?? -1;

const opponent: Step = { kind: "player" };
const own: Step = { kind: "own" };
const show = (n: number, keep: number, test?: Test): Step => ({ kind: "cards", keep, show: (c) => c.draw(n, test) });
const theirs = (n: number): Step => ({ kind: "cards", keep: 1, show: (c, [[who]]) => c.random(c.deck(who), n) });
const enough = (n: number, test: Test) => (c: Seat) => c.count(test) >= n;
/** Events about packs only work while everyone holds one with something left to pick. */
const packs = (c: Seat) => Array.from({ length: c.players }, (_, i) => c.pack(i).length).every((n) => n >= 3);

/** Random cards from the same archetype. Too few in the cube? Then others of the same type and attribute. */
function relatives(c: Seat, id: number, n: number) {
  const card = c.cards[id];
  const kin = c.draw(n, (x) => x.id !== id && (x.traits.archetype ?? []).some((a) => card.traits.archetype?.includes(a)));
  const alike = c.draw(n - kin.length, (x) => x.id !== id && !kin.includes(x.id) && typeOf(x) === typeOf(card) && attributeOf(x) === attributeOf(card));
  return [...kin, ...alike];
}
function biggestArchetype(c: Seat) {
  const counts = new Map<string, number>();
  for (const id of c.deck()) for (const a of c.cards[id].traits.archetype ?? []) counts.set(a, (counts.get(a) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}
function drawnAttribute(c: Seat) {
  const all = ["DARK", "LIGHT", "EARTH", "WATER", "FIRE", "WIND"].filter((a) => c.count(has("attribute", a)) >= 4);
  return all[Math.floor(c.roll * all.length)];
}
const rarestType = (c: Seat) => ["Monster", "Spell", "Trap"].filter((t) => c.count(has("type", t)) > 0)
  .map((t) => ({ t, n: c.deck().filter((id) => typeOf(c.cards[id]) === t).length })).sort((a, b) => a.n - b.n)[0]?.t;

export const pegasus: DraftEvent[] = [
  // --- Against an opponent ---
  { id: "sabotage", name: "Sabotage", text: "Choose an opponent. You see 2 random cards from their deck and destroy 1 of them.",
    steps: [opponent, { ...theirs(2), ask: "Choose the card to destroy" }], run: (c, [[who], cards]) => c.destroy(cards, who) },
  { id: "theft", name: "Theft", text: "Choose an opponent. You steal a random card from their deck.",
    steps: [opponent], run: (c, [[who]]) => c.move(c.random(c.deck(who), 1), who, c.me) },
  { id: "eye", name: "Millennium Eye", text: "Choose an opponent. You see 3 random cards from their deck and get a copy of 1. They keep theirs.",
    steps: [opponent, { ...theirs(3), ask: "Choose the card to copy" }], run: (c, [[who], cards]) => c.copy(cards, who) },
  { id: "mind-swap", name: "Mind swap", text: "Choose an opponent. You get the last 2 cards in their deck, and whoever chose you gets your last 2.",
    steps: [opponent], run: (c, [[who]]) => c.move(c.deck(who).slice(-2), who, c.me) },
  { id: "cut", name: "Cut in line", text: "Choose an opponent. You see the pack they're about to pick from and take 1 card out of it.",
    steps: [opponent, { kind: "cards", keep: 1, show: (c, [[who]]) => c.pack(who), ask: "Take a card from their pack" }], when: packs, run: (c, [[who], cards]) => c.takeFromPack(cards, who) },
  { id: "copycat", name: "Copycat", text: "Choose an opponent. You get a copy of a random card from their deck.",
    steps: [opponent], run: (c, [[who]]) => c.copy(c.random(c.deck(who), 1), who) },
  { id: "exchange", name: "Exchange", text: "Choose a card from your deck to give away, then the opponent who gets it. You get a random card from them.",
    steps: [{ ...own, ask: "Choose the card to give away" }, opponent],
    first: (c, [cards, [who]]) => c.move(cards, c.me, who), run: (c, [, [who]]) => c.move(c.random(c.deck(who), 1), who, c.me) },
  { id: "pickpocket", name: "Pickpocket", text: "Choose an opponent. You see 2 random cards from their deck and take 1. They get a random card from you.",
    steps: [opponent, { ...theirs(2), ask: "Choose the card to take" }],
    first: (c, [[who], cards]) => c.move(cards, who, c.me), run: (c, [[who]]) => c.move(c.random(c.deck(), 1), c.me, who) },
  { id: "curse", name: "Curse", text: "Choose an opponent. A random card in their deck turns into another random card of the same type.",
    steps: [opponent], run: (c, [[who]]) => {
      const [id] = c.random(c.deck(who), 1);
      if (id === undefined) return;
      c.destroy([id], who);
      c.get(c.draw(1, (x) => x.id !== id && typeOf(x) === typeOf(c.cards[id])), who);
    } },
  { id: "friendship", name: "Friendship", text: "Choose an opponent. You each get a copy of a random card from the other's deck.",
    steps: [opponent], run: (c, [[who]]) => { c.copy(c.random(c.deck(who), 1), who); c.copy(c.random(c.deck(), 1), c.me, who); } },

  // --- With a card from your own deck ---
  { id: "duplicate", name: "Duplicate", text: "Choose a card from your deck. You get 1 copy of it.",
    steps: [own], run: (c, [cards]) => c.copy(cards, c.me) },
  { id: "gift", name: "Poisoned gift", text: "Choose a card from your deck. It goes to the player on your left, and you get one from your right.",
    steps: [{ ...own, ask: "Choose the card to give away" }], run: (c, [cards]) => c.move(cards, c.me, c.left) },
  { id: "reunion", name: "Family reunion", text: "Choose a card from your deck. You get 3 random cards from its archetype.",
    steps: [{ kind: "own", only: (card, c) => (card.traits.archetype ?? []).some((a) => c.count(has("archetype", a)) > 1) }], run: (c, [[id]]) => { if (id !== undefined) c.get(relatives(c, id, 3)); } },
  { id: "transformation", name: "Transformation", text: "Choose a card from your deck. It turns into a random card from the same archetype, or else of the same type.",
    steps: [own], run: (c, [[id]]) => { if (id !== undefined) { c.destroy([id]); c.get(relatives(c, id, 1)); } } },
  { id: "trade-in", name: "Trade-in", text: "Choose a card from your deck to hand in. You see 3 cards from the cube and get 1 in its place.",
    steps: [{ ...own, ask: "Choose the card to hand in" }, show(3, 1)], run: (c, [old, cards]) => { c.destroy(old); c.get(cards); } },
  { id: "recycling", name: "Recycling", text: "Choose a card from your deck to destroy. You get 2 random cards of the same type.",
    steps: [{ ...own, ask: "Choose the card to destroy" }], run: (c, [[id]]) => { if (id !== undefined) { c.destroy([id]); c.get(c.draw(2, (x) => x.id !== id && typeOf(x) === typeOf(c.cards[id]))); } } },
  { id: "spirit", name: "Kindred spirits", text: "Choose a monster from your deck. You see 3 monsters with the same Attribute and keep 1.",
    steps: [{ kind: "own", only: monster }, { kind: "cards", keep: 1, show: (c, [[id]]) => c.draw(3, (x) => id !== undefined && x.id !== id && attributeOf(x) === attributeOf(c.cards[id])) }], run: (c, [, cards]) => c.get(cards) },
  { id: "melting-pot", name: "Melting pot", text: "Choose a card from your deck. All chosen cards are handed out again, one to each player, and never to their owner.",
    steps: [{ ...own, ask: "Choose the card to throw in" }], run: (c, [cards]) => c.move(cards, c.me, (c.me + 1 + Math.floor(c.roll * (c.players - 1))) % c.players) },

  // --- Cards to choose from ---
  { id: "chest", name: "Treasure chest", text: "You see 5 cards from the cube and keep 1.", steps: [show(5, 1)], run: (c, [cards]) => c.get(cards) },
  { id: "sacrifice", name: "Sacrifice", text: "2 random cards in your deck are destroyed. You see 5 cards from the cube and keep 2.",
    steps: [show(5, 2)], run: (c, [cards]) => { c.destroy(c.random(c.deck(), 2)); c.get(cards); } },
  { id: "spells", name: "Spell book", text: "You see 4 Spells and keep 1.", steps: [show(4, 1, spell)], when: enough(4, spell), run: (c, [cards]) => c.get(cards) },
  { id: "traps", name: "Trap master", text: "You see 4 Traps and keep 1.", steps: [show(4, 1, trap)], when: enough(4, trap), run: (c, [cards]) => c.get(cards) },
  { id: "monsters", name: "Monster parade", text: "You see 5 monsters and keep 1.", steps: [show(5, 1, monster)], when: enough(5, monster), run: (c, [cards]) => c.get(cards) },
  { id: "extra", name: "Extra power", text: "You see 4 Extra Deck monsters and keep 1.", steps: [show(4, 1, extra)], when: enough(4, extra), run: (c, [cards]) => c.get(cards) },
  { id: "heavy", name: "Heavyweights", text: "You see 4 monsters of Level 7 or higher and keep 1.", steps: [show(4, 1, (x) => level(x) >= 7)], when: enough(4, (x) => level(x) >= 7), run: (c, [cards]) => c.get(cards) },
  { id: "craze", name: "Attribute craze", text: "One Attribute is drawn for everyone. You see 4 monsters with it and keep 1.",
    steps: [{ kind: "cards", keep: 1, show: (c) => c.draw(4, has("attribute", drawnAttribute(c))), ask: (c) => `The Attribute is ${drawnAttribute(c)}. Choose a card to keep` }],
    when: (c) => drawnAttribute(c) !== undefined, run: (c, [cards]) => c.get(cards) },
  { id: "bandwagon", name: "Bandwagon", text: "You see 3 cards from the archetype you have most of and keep 1.",
    steps: [{ kind: "cards", keep: 1, show: (c) => {
      const kin = c.draw(3, has("archetype", biggestArchetype(c)));
      return [...kin, ...c.draw(3 - kin.length, (x) => !kin.includes(x.id))];
    }, ask: (c) => { const name = biggestArchetype(c); return name ? `Your biggest archetype is ${name}. Choose a card to keep` : "You have no archetype yet. Choose a card to keep"; } }], run: (c, [cards]) => c.get(cards) },
  { id: "grave", name: "Graverobber", text: "You see up to 4 cards that were destroyed or thrown away in this draft and keep 1.",
    steps: [{ kind: "cards", keep: 1, show: (c) => c.dig(4) }], when: (c) => new Set(c.grave).size >= 4 * c.players, run: (c, [cards]) => c.get(cards) },
  { id: "time-machine", name: "Time machine", text: "The last card in your deck is destroyed. You see 4 cards from the cube and get 1 in its place.",
    steps: [show(4, 1)], run: (c, [cards]) => { c.destroy(c.deck().slice(-1)); c.get(cards); } },
  { id: "storm", name: "Mystical storm", text: "A random Spell or Trap in your deck is destroyed. You see 3 others and keep 1.",
    steps: [show(3, 1, (x) => spell(x) || trap(x))], when: enough(3, (x) => spell(x) || trap(x)),
    run: (c, [cards]) => { c.destroy(c.random(c.deck().filter((id) => !monster(c.cards[id])), 1)); c.get(cards); } },
  { id: "double", name: "Double pick", text: "You take 1 extra card from the pack you're about to pick from.",
    steps: [{ kind: "cards", keep: 1, show: (c) => c.pack(), ask: "Take an extra card from your pack" }], when: packs, run: (c, [cards]) => c.takeFromPack(cards, c.me) },

  // --- Luck only ---
  { id: "present", name: "Pegasus's present", text: "Everyone gets 2 random cards from the cube.", steps: [], run: (c) => c.get(c.draw(2)) },
  { id: "shadow", name: "Shadow Realm", text: "A random card in your deck is destroyed. You get 2 random cards from the cube.",
    steps: [], run: (c) => { c.destroy(c.random(c.deck(), 1)); c.get(c.draw(2)); } },
  { id: "fresh", name: "Fresh start", text: "3 random cards in your deck are replaced by 3 random cards from the cube.",
    steps: [], run: (c) => { const old = c.random(c.deck(), 3); c.destroy(old); c.get(c.draw(old.length)); } },
  { id: "chairs", name: "Musical chairs", text: "A random card from every deck moves to the player on the right.",
    steps: [], run: (c) => c.move(c.random(c.deck(), 1), c.me, c.right) },
  { id: "bigger", name: "Bigger packs", text: "2 cards from the cube are added to every pack going around.", steps: [], when: packs, run: (c) => c.addToPack(c.draw(2)) },
  { id: "idea", name: "Borrowed idea", text: "You get a copy of the last card in the deck of the player on your right.",
    steps: [], run: (c) => c.copy(c.deck(c.right).slice(-1), c.right) },
  { id: "champion", name: "Champion", text: "You get a copy of the monster with the most ATK in your deck.",
    steps: [], run: (c) => c.copy(c.deck().filter((id) => monster(c.cards[id])).sort((a, b) => atk(c)(b) - atk(c)(a)).slice(0, 1), c.me) },
  { id: "weakest", name: "Weakest link", text: "The monster with the least ATK in your deck is replaced by a random monster.",
    steps: [], when: enough(1, monster), run: (c) => {
      const old = c.deck().filter((id) => monster(c.cards[id])).sort((a, b) => atk(c)(a) - atk(c)(b)).slice(0, 1);
      c.destroy(old);
      c.get(c.draw(old.length, (x) => monster(x) && !old.includes(x.id)));
    } },
  { id: "balance", name: "Balance", text: "You get a random card of the type you have least of: Monster, Spell or Trap.",
    steps: [], run: (c) => c.get(c.draw(1, has("type", rarestType(c)))) },
];
