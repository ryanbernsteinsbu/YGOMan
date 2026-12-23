import type { YgoproCard } from "./catalog";

// YGOPRODeck gives each card one archetype at most, and often none. The game's own rule is that a card belongs
// to every archetype in its name, plus the ones its text says it is treated as.

const LIST = '(?:"[^"\\n]{2,40}"(?:,? and/or |,? and |,? or |, )?)+';
const KIND = "(?:non-)?(?:(?:Normal|Effect|Fusion|Synchro|Xyz|Link|Ritual|Pendulum|Tuner|Quick-Play|Continuous|Equip|Field|Counter|DARK|LIGHT|EARTH|WATER|FIRE|WIND) )*(?:card|monster|Spell|Trap|Tuner)s?\\b";
/** Texts name an archetype like this: 1 "Toon" monster, "Aesir" or "Nordic" cards. */
const GROUPS = new RegExp(`(${LIST}) ${KIND}`, "g");
const TREATED = new RegExp(`(not )?(?:always )?treated as (?:an? )?(${LIST}) (?:card|monster)`, "g");
/** Labels in YGOPRODeck's archetype field that aren't archetypes. */
const NOT_ARCHETYPES = new Set(["Recolored counterpart", "-Eyes Dragon", "Signature move", "Trap Monster", "Fan-Made Cards", "Konami Arcade Games"]);
/** Everyday words that many cards outside these archetypes have in their name too, such as Magician of Faith. */
const COMMON_WORDS = new Set(["Magician", "Hole", "Crystal", "Heart", "Forbidden"]);

const plain = (s: string) => s.replace(/[“”]/g, '"').replace(/’/g, "'");
const quoted = (list: string) => [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Learns the archetypes from all cards, and returns a function that gives a card's own, longest name first. */
export function archetypeFinder(cards: YgoproCard[]) {
  const given = new Set(cards.flatMap((c) => c.archetype ?? []));
  const names = new Set(cards.map((c) => plain(c.name)));
  const groups = new Set(cards.flatMap((c) => [...plain(c.desc).matchAll(GROUPS)].flatMap((m) => quoted(m[1]))));
  const known = [...groups].filter((g) => g === g.trim() && !COMMON_WORDS.has(g) && (given.has(g) || !names.has(g)))
    .map((name) => ({ name, word: new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`) })); // "Cartoon" isn't Toon

  return (c: YgoproCard): string[] => {
    const name = plain(c.name);
    const found = new Set(known.filter((k) => name.includes(k.name) && k.word.test(name)).map((k) => k.name));
    for (const [, not, list] of plain(c.desc).matchAll(TREATED)) {
      for (const g of quoted(list)) if (not) found.delete(g); else found.add(g);
    }
    if (c.archetype && !NOT_ARCHETYPES.has(c.archetype)) found.add(c.archetype);
    return [...found].sort((a, b) => b.length - a.length || a.localeCompare(b));
  };
}
