import type { DeckSettings } from "../types";

const RACES = [
  "Aqua", "Beast", "Beast-Warrior", "Creator God", "Cyberse", "Dinosaur", "Divine-Beast", "Dragon", "Fairy", "Fiend", "Fish",
  "Illusion", "Insect", "Machine", "Plant", "Psychic", "Pyro", "Reptile", "Rock", "Sea Serpent", "Spellcaster", "Thunder",
  "Warrior", "Winged Beast", "Wyrm", "Zombie",
];
const monster = { kind: ["Monster"] };

export const deck: DeckSettings = {
  formats: [
    { id: "tcg", name: "TCG (latest)" },
    { id: "genesys", name: "Genesys", pointCap: 100 },
    { id: "edison", name: "Edison (March 2010)" },
    { id: "goat", name: "GOAT (April 2005)" },
    { id: "ocg", name: "OCG (latest)" },
  ],
  zones: [
    { id: "main", name: "Main deck", min: 40, max: 60 },
    { id: "extra", name: "Extra deck", min: 0, max: 15 },
    { id: "side", name: "Side deck", min: 0, max: 15, any: true },
  ],
  groups: [
    { id: "Monster", name: "Monsters", color: "#b8662b" },
    { id: "Spell", name: "Spells", color: "#14806a" },
    { id: "Trap", name: "Traps", color: "#8a3a8f" },
  ],
  filters: [
    { id: "kind", label: "Card type", field: "kind", kind: "choice", options: ["Monster", "Spell", "Trap"] },
    { id: "tags", label: "Monster kind", field: "tags", kind: "tags", when: monster, options: ["Normal", "Effect", "Ritual", "Fusion", "Synchro", "Xyz", "Link", "Pendulum", "Tuner", "Flip", "Gemini", "Spirit", "Toon", "Union"] },
    { id: "spell", label: "Spell kind", field: "race", kind: "choice", when: { kind: ["Spell"] }, options: ["Normal", "Quick-Play", "Continuous", "Equip", "Field", "Ritual"] },
    { id: "trap", label: "Trap kind", field: "race", kind: "choice", when: { kind: ["Trap"] }, options: ["Normal", "Continuous", "Counter"] },
    { id: "attribute", label: "Attribute", field: "attribute", kind: "choice", when: monster, options: ["DARK", "LIGHT", "EARTH", "WATER", "FIRE", "WIND", "DIVINE"] },
    { id: "race", label: "Monster type", field: "race", kind: "choice", when: monster, options: RACES },
    { id: "level", label: "Level / Rank", field: "level", kind: "range", when: monster, unless: { tags: ["Link"] } },
    { id: "link", label: "Link rating", field: "link", kind: "range", when: { kind: ["Monster"], tags: ["Link"] } },
    { id: "scale", label: "Pendulum scale", field: "scale", kind: "range", when: { kind: ["Monster"], tags: ["Pendulum"] } },
    { id: "atk", label: "ATK", field: "atk", kind: "range", when: monster },
    { id: "def", label: "DEF", field: "def", kind: "range", when: monster, unless: { tags: ["Link"] } },
  ],
  flags: [
    { name: "Engine", flags: ["Engine requirement", "1 card starter", "2 card starter", "Extender", "Searcher", "Boss monster", "Brick"] },
    { name: "Interaction", flags: ["Hand trap", "Board breaker", "Negate", "Floodgate", "Removal"] },
    { name: "Support", flags: ["Draw", "Protection", "Recovery"] },
    { name: "Plan", flags: ["Going first", "Going second"] },
  ],
  handSize: 5,
  traits: [
    { id: "archetype", name: "Archetypes", of: "cards", tag: true },
    { id: "type", name: "Card types", of: "cards", colors: { Monster: "var(--series-2)", Spell: "var(--series-3)", Trap: "var(--series-7)" } },
    {
      id: "attribute", name: "Attributes", of: "monsters",
      colors: {
        DARK: "var(--series-7)", LIGHT: "var(--series-4)", EARTH: "var(--series-2)", WATER: "var(--series-1)",
        FIRE: "var(--series-8)", WIND: "var(--series-6)", DIVINE: "var(--series-5)",
      },
    },
  ],
};

/** "effect_pendulum" counts as Pendulum, "xyz" as Xyz. */
export const monsterPart = (frame: string) => {
  const part = frame.endsWith("_pendulum") ? "pendulum" : frame;
  return part[0].toUpperCase() + part.slice(1);
};
