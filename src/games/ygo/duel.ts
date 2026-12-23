import type { DuelBoard, DuelPlay } from "../types";

const MONSTER = ["Monster"];
const SPELL = ["Spell", "Trap"];
const ELSEWHERE = ["deck", "extra", "grave", "banished"];
const ATK = { up: true, turned: false }, DEF = { up: true, turned: true }, FACE_DOWN = { up: false, turned: true };

const monster = (icon: DuelPlay["icon"], name: string, log: string, rest: Partial<DuelPlay> & typeof ATK): DuelPlay => ({ icon, name, log, groups: MONSTER, slots: ["monster", "extra-monster"], ...rest });
const spell = (icon: DuelPlay["icon"], name: string, log: string, rest: Partial<DuelPlay>): DuelPlay => ({ icon, name, log, groups: SPELL, slots: ["spell", "pendulum"], up: true, turned: false, ...rest });

const row = (id: string, name: string, at: number, kind: (n: number) => string) =>
  [1, 2, 3, 4, 5].map((n) => ({ id: `${id}${n}`, name: `${name} ${n}`, kind: kind(n), col: n, row: at }));

export const board: DuelBoard = {
  life: 8000,
  lifeName: "LP",
  hand: 5,
  phases: [
    { name: "Draw Phase", short: "DP" }, { name: "Standby Phase", short: "SP" }, { name: "Main Phase 1", short: "M1" },
    { name: "Battle Phase", short: "BP" }, { name: "Main Phase 2", short: "M2" }, { name: "End Phase", short: "EP" },
  ],
  columns: 7,
  rows: 5,
  piles: {
    deck: { name: "Deck", col: 6, row: 4 },
    extra: { name: "Extra Deck", col: 0, row: 4 },
    grave: { name: "Graveyard", col: 6, row: 3 },
    banished: { name: "Banished pile", col: 6, row: 2 },
  },
  slots: [
    ...row("m", "Monster Zone", 3, () => "monster"),
    ...row("s", "Spell & Trap Zone", 4, (n) => (n === 1 || n === 5 ? "pendulum" : "spell")),
    { id: "field", name: "Field Zone", kind: "field", col: 0, row: 3 },
    { id: "e1", name: "Extra Monster Zone 1", kind: "extra-monster", col: 2, row: 2, shared: true },
    { id: "e2", name: "Extra Monster Zone 2", kind: "extra-monster", col: 4, row: 2, shared: true },
  ],
  tokens: { field: "frame", value: "token" },
  related: { trait: "archetype", field: "archetypes" },
  classic: ["edison", "goat"],
  positions: ["Attack Position", "Defense Position"],
  turns: ["monster", "extra-monster"],
  stats: [{ id: "atk", name: "ATK" }, { id: "def", name: "DEF" }],
  plays: [
    monster("summon", "Normal Summon", "Normal Summons %", { from: ["hand"], ...ATK }),
    monster("set", "Set", "Sets %", { from: ["hand"], ...FACE_DOWN }),
    monster("attack", "Special Summon in ATK", "Special Summons % in Attack Position", { notParts: ["Link"], ...ATK }),
    monster("defense", "Special Summon in DEF", "Special Summons % in Defense Position", { notParts: ["Link"], ...DEF }),
    monster("stack", "Summon on top of a monster", "Special Summons % on top of a monster", { from: ["extra"], parts: ["Xyz"], onto: true, ...ATK }),
    monster("link", "Link Summon", "Special Summons %", { parts: ["Link"], slots: ["extra-monster", "monster"], ...ATK }),
    monster("set", "Set", "Sets %", { from: ELSEWHERE, notParts: ["Link"], ...FACE_DOWN }),
    monster("scale", "Activate as Pendulum Scale", "activates % in a Pendulum Zone", { parts: ["Pendulum"], slots: ["pendulum"], activates: true, ...ATK }),
    monster("place", "Place in Spell & Trap Zone", "places % in the Spell & Trap Zone", { slots: ["spell", "pendulum"], ...ATK }),
    spell("activate", "Activate", "activates %", { notParts: ["Field"], activates: true }),
    spell("activate", "Activate", "activates %", { parts: ["Field"], slots: ["field"], activates: true }),
    spell("set", "Set", "Sets %", { notParts: ["Field"], up: false }),
    spell("set", "Set", "Sets %", { parts: ["Field"], slots: ["field"], up: false }),
    spell("attack", "Special Summon as a monster", "Special Summons % as a monster", { groups: ["Trap"], slots: ["monster"] }),
  ],
};
