import { z } from "zod";
import { defineGame } from "../types";
import { loadCatalog } from "./catalog";
import { deck, monsterPart } from "./deck";
import { board } from "./duel";
import { suggestFlags } from "./flags";
import { icons, levelName } from "./icons";
import { csv, ydk, ydke } from "./lists";
import { pegasus } from "./pegasus";
import { loadDecks } from "./popular";

const Attributes = z.object({
  type: z.string(),
  frame: z.string(),
  race: z.string(),
  text: z.string(),
  kind: z.enum(["Monster", "Spell", "Trap", "Other"]),
  /** For monsters: Effect, Tuner, Pendulum... */
  tags: z.array(z.string()),
  attribute: z.string().nullable(),
  archetypes: z.array(z.string()).default([]), // empty until the next import
  atk: z.number().nullable(),
  def: z.number().nullable(),
  level: z.number().nullable(),
  scale: z.number().nullable(),
  link: z.number().nullable(),
  linkMarkers: z.array(z.string()),
});
export type YgoAttributes = z.infer<typeof Attributes>;

const EXTRA_DECK = /^(fusion|synchro|xyz|link)/;
const points = (n: number | null) => (n === -1 ? "?" : n);

export const ygo = defineGame<YgoAttributes>({
  id: "ygo",
  name: "Yu-Gi-Oh!",
  attributes: Attributes,
  loadCatalog,
  // Loaded when it is needed, because it brings the whole duel engine.
  referee: async () => (await import("./referee")).referee,
  describe(a) {
    const isMonster = a.kind === "Monster";
    const stats: [string, string | number | null][] = [
      ["Attribute", a.attribute],
      [levelName(a), a.level],
      ["Link", a.link],
      ["Link arrows", a.linkMarkers.join(", ") || null],
      ["Scale", a.scale],
      ["ATK", isMonster ? points(a.atk) : null],
      ["DEF", isMonster && a.link === null ? points(a.def) : null],
      ["Archetype", a.archetypes.join(", ") || null],
    ];
    return {
      typeLine: isMonster ? `${a.race} ${a.type}` : a.type,
      stats: stats.flatMap(([label, value]) => (value === null ? [] : [{ label, value: String(value) }])),
      text: a.text,
      icons: icons(a),
    };
  },
  loadDecks,
  listFormats: [ydk, ydke, csv],
  deck,
  suggestFlags,
  duel: board,
  draftEvents: { name: "Pegasus", list: pegasus },
  traitsOf: (a) => ({
    archetype: a.archetypes,
    ...(a.kind !== "Other" && { type: [a.kind] }),
    ...(a.kind === "Monster" && { race: [a.race] }),
    ...(a.attribute && { attribute: [a.attribute] }),
  }),
  groupOf: (a) => (a.kind === "Other" ? null : { group: a.kind, part: a.kind === "Monster" ? monsterPart(a.frame) : a.race }),
  zoneOf: (a) => (a.frame === "token" || a.frame === "skill" ? null : EXTRA_DECK.test(a.frame) ? "extra" : "main"),
});
