import { type CollectionFilter, SORTS } from "./collection";

/** The table's filters as they stand in the page address. */
export type FilterParams = Partial<Record<"name" | "type" | "set" | "rarity" | "atLeast" | "location" | "owner" | "sort" | "dir" | "page", string>>;

export const positive = (text: string | undefined) => {
  const n = Number(text);
  return Number.isInteger(n) && n > 0 && n < 1e7 ? n : undefined;
};

/** Anyone can edit an address, so anything that makes no sense is ignored. */
export const toFilter = (p: FilterParams, me: string): CollectionFilter => ({
  name: p.name?.slice(0, 100),
  type: p.type?.slice(0, 100),
  set: p.set?.slice(0, 100),
  rarity: p.rarity?.slice(0, 100),
  atLeast: positive(p.atLeast),
  location: p.location === "none" ? "none" : positive(p.location),
  owner: p.owner === "all" ? undefined : p.owner ?? me,
  sort: SORTS.find((s) => s === p.sort),
  descending: p.dir === "desc",
  page: positive(p.page),
});
