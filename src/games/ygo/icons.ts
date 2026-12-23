import type { CardIcon } from "../types";
import { deck } from "./deck";
import type { YgoAttributes } from "./index";

const options = (id: string) => deck.filters.flatMap((f) => (f.id === id && f.kind !== "range" ? f.options : []));
const file = (name: string) => `/icons/ygo/${name.toLowerCase().replace(/[^a-z]+/g, "-")}.svg`;

/** Values with a picture in public/icons/ygo. Anything newer simply shows none. */
export const PICTURES = {
  attribute: options("attribute"),
  type: options("race"),
  ability: ["Tuner", "Flip", "Gemini", "Spirit", "Toon", "Union"],
  spell: options("spell"),
  trap: options("trap"),
};

export function icons(a: YgoAttributes): CardIcon[] {
  const picture = (group: keyof typeof PICTURES, name: string, value: string | null, text = value ?? ""): CardIcon[] =>
    value !== null && PICTURES[group].includes(value) ? [{ src: file(`${group}-${value}`), name, text }] : [];
  const counter = (name: string, count: number | null): CardIcon[] =>
    count === null ? [] : [{ src: file(name), name, text: `${name} ${count}`, count }];

  if (a.kind === "Spell") return picture("spell", "Card type", a.race, a.type);
  if (a.kind === "Trap") return picture("trap", "Card type", a.race, a.type);
  if (a.kind !== "Monster") return [];
  return [
    ...picture("attribute", "Attribute", a.attribute),
    ...counter(levelName(a), a.level),
    ...counter("Link", a.link),
    ...picture("type", "Type", a.race),
    ...a.tags.flatMap((tag) => picture("ability", "Ability", tag)),
  ];
}

export const levelName = (a: YgoAttributes) => (a.frame.startsWith("xyz") ? "Rank" : "Level");
