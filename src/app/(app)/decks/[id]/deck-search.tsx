"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { CardImage } from "@/components/card-image";
import { carryCard } from "@/components/drag-card";
import { type DeckCard, toggleTag } from "@/core/deck-rules";
import type { DeckQuery } from "@/core/deck-search";
import type { DeckFilter, DeckSettings } from "@/games/types";
import { RuleLabel } from "./card-tile";
import { type HoverControl, hoverProps } from "./use-hover";

type Range = { min?: number; max?: number };
type Fields = Record<string, string[] | Range>;
const LIMITS = [[0, "Forbidden"], [1, "Limited"], [2, "Semi-limited"], [3, "Unlimited"]] as const;
const MANY = 14; // more options than this become a dropdown

const picked = (fields: Fields, id: string) => { const v = fields[id]; return Array.isArray(v) ? v : []; };
/** A filter only shows, and only counts, when it can match every card the other filters leave. */
function applies(f: DeckFilter, fields: Fields, all: DeckFilter[]) {
  const meets = ([id, values]: [string, string[]]) => {
    const on = picked(fields, id);
    // A card has all the chosen tags, but only one of the chosen options: with Monster and Spell both on, ATK would lose the spells.
    return all.find((x) => x.id === id)?.kind === "tags" ? on.some((v) => values.includes(v)) : on.length > 0 && on.every((v) => values.includes(v));
  };
  return Object.entries(f.when ?? {}).every(meets) && !Object.entries(f.unless ?? {}).some(meets);
}

export function DeckSearch({ gameId, game, format, sets, combos, inDeck, onPick, hover, onDrag, onDropCard }: {
  gameId: string;
  game: DeckSettings;
  format: DeckSettings["formats"][number];
  sets: string[];
  /** By filter id: the sets of tags that real cards have. */
  combos: Record<string, string[][]>;
  /** Copies already in the deck. */
  inDeck: (card: DeckCard) => number;
  onPick: (card: DeckCard, how: "add" | "side" | "details") => void;
  hover: HoverControl;
  onDrag: (card: DeckCard | null) => void;
  /** A deck card was dropped here, which removes it. */
  onDropCard: () => void;
}) {
  const setList = useId();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [set, setSet] = useState("");
  const [fields, setFields] = useState<Fields>({});
  const [limits, setLimits] = useState<number[]>([]);
  const [points, setPoints] = useState<Range>({});
  const [sort, setSort] = useState("name");
  const [result, setResult] = useState<{ key: string; page: number; cards: DeckCard[]; hasMore: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState({ key: "", n: 1 });

  const usesPoints = format.pointCap !== undefined;
  const filters = game.filters.filter((f) => applies(f, fields, game.filters));
  const query: DeckQuery = {
    game: gameId, format: format.id, sort,
    ...(name.trim() && { name }), ...(text.trim() && { text }), ...(set.trim() && { set }),
    ...(usesPoints ? { points } : { limits }),
    fields: Object.fromEntries(filters.flatMap((f) => (fields[f.id] ? [[f.id, fields[f.id]]] : []))),
  };
  const key = JSON.stringify(query);
  const wantedPage = page.key === key ? page.n : 1; // any change of filter starts at the top

  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/deck-cards?q=${encodeURIComponent(JSON.stringify({ ...JSON.parse(key), page: wantedPage }))}`, { signal: abort.signal });
        if (!res.ok) throw new Error(String(res.status));
        const found: { cards: DeckCard[]; hasMore: boolean } = await res.json();
        setFailed(false);
        setResult((old) => ({ key, page: wantedPage, hasMore: found.hasMore, cards: wantedPage > 1 && old?.key === key ? [...old.cards, ...found.cards] : found.cards }));
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    }, 200);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [key, wantedPage]);

  const toggle = (id: string, value: string) => setFields((old) => {
    const now = picked(old, id);
    if (combos[id]) return { ...old, [id]: toggleTag(now, value, combos[id]) };
    return { ...old, [id]: now.includes(value) ? now.filter((v) => v !== value) : [...now, value] };
  });
  const active = Boolean(name || text || set || limits.length || points.min !== undefined || points.max !== undefined || Object.values(fields).some((v) => (Array.isArray(v) ? v.length : v.min !== undefined || v.max !== undefined)));
  const clear = () => { setName(""); setText(""); setSet(""); setFields({}); setLimits([]); setPoints({}); };

  return (
    <section
      aria-label="Card search"
      className="flex min-h-0 flex-1 flex-col p-3 text-sm"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onDropCard(); }}
    >
      <div className="grid gap-2">
        <input type="search" className="filter min-h-10! text-base!" aria-label="Card name" placeholder="Card name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <input type="search" className="filter" aria-label="Words in the card's text" placeholder="Card text" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
          <input type="search" className="filter" aria-label="Set name or code" placeholder="Set" list={setList} autoComplete="off" value={set} onChange={(e) => setSet(e.target.value)} />
          <datalist id={setList}>{sets.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        <div className="grid max-h-[38dvh] gap-2 overflow-y-auto max-lg:max-h-[24dvh]">
          {filters.map((f) => (f.kind === "range"
            ? <RangeBox key={f.id} label={f.label} value={(fields[f.id] as Range | undefined) ?? {}} onChange={(range) => setFields((old) => ({ ...old, [f.id]: range }))} />
            : f.options.length > MANY
              ? (
                <label key={f.id} className="flex items-center gap-2"><span className="w-24 shrink-0 text-muted">{f.label}</span>
                  <select className="filter" value={picked(fields, f.id)[0] ?? ""} onChange={(e) => setFields((old) => ({ ...old, [f.id]: e.target.value ? [e.target.value] : [] }))}>
                    <option value="">Any</option>
                    {f.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </label>
              )
              : <Chips key={f.id} label={f.label} options={f.options.map((o) => [o, o])} on={picked(fields, f.id)} toggle={(o) => toggle(f.id, o)} />))}
          {!game.kind && (usesPoints
            ? <RangeBox label="Points" value={points} onChange={setPoints} />
            : <Chips label="Limit" options={LIMITS} on={limits} toggle={(n) => setLimits((old) => (old.includes(n) ? old.filter((x) => x !== n) : [...old, n]))} />)}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
          <label className="flex items-center gap-2 text-muted">Sort
            <select className="filter w-auto! text-ink" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="name">Name</option>
              {filters.filter((f) => f.kind === "range").map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              {usesPoints && <option value="points">Points</option>}
              <option value="price">Price</option>
            </select>
          </label>
          {active && <button className="link cursor-pointer text-muted" onClick={clear}>Clear filters</button>}
        </div>
      </div>

      <p role="status" className="py-1 text-muted">
        {failed ? "Search isn't answering. Try again in a moment." : result?.key === key && !result.cards.length ? "No cards match." : ""}
      </p>
      <ul className={`min-h-40 flex-1 overflow-y-auto overscroll-contain ${result && result.key !== key ? "opacity-60" : ""}`}>
        {result?.cards.map((card) => (
          <li key={card.id} className="flex items-center">
            <ResultButton card={card} format={game.kind ? null : format.id} count={inDeck(card)} place={game.kind === "cube" ? "cube" : "deck"} onPick={onPick} hover={hover} onDrag={onDrag} />
            <button className="btn mr-1 hidden min-w-10 pointer-coarse:inline-flex" aria-label={`Add ${card.name}`} onClick={() => onPick(card, "add")}><Plus /></button>
          </li>
        ))}
        {result?.key === key && result.hasMore && <li className="p-2 text-center"><button className="btn" onClick={() => setPage({ key, n: result.page + 1 })}><ChevronDown />Show more</button></li>}
      </ul>
    </section>
  );
}

function ResultButton({ card, format, count, place, onPick, hover, onDrag }: {
  card: DeckCard; format: string | null; count: number; place: string;
} & Pick<Parameters<typeof DeckSearch>[0], "onPick" | "hover" | "onDrag">) {
  const [touch, setTouch] = useState(false);
  return (
    <button
      draggable
      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md p-1 text-left hover:bg-bg"
      {...hoverProps(card, hover, true)}
      onPointerDown={(e) => setTouch(e.pointerType !== "mouse")}
      onClick={(e) => onPick(card, touch && e.detail ? "details" : e.shiftKey ? "side" : "add")}
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", card.name); carryCard(e); hover.close(); onDrag(card); }}
      onDragEnd={() => onDrag(null)}
    >
      <CardImage cardId={card.id} className="w-9" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{card.name}</span>
        <span className="block truncate text-xs text-muted">{card.typeLine}</span>
      </span>
      {count > 0 && <span className="text-xs text-muted tabular-nums">{count} in {place}</span>}
      <RuleLabel card={card} format={format} />
    </button>
  );
}

function Chips<T extends string | number>({ label, options, on, toggle }: {
  label: string; options: readonly (readonly [T, string])[]; on: T[]; toggle: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      <span className="w-24 shrink-0 pt-1 text-muted">{label}</span>
      <span className="flex flex-wrap gap-1">{options.map(([value, name]) => <button key={value} className="chip" aria-pressed={on.includes(value)} onClick={() => toggle(value)}>{name}</button>)}</span>
    </div>
  );
}

function RangeBox({ label, value, onChange }: { label: string; value: Range; onChange: (range: Range) => void }) {
  const box = (end: "min" | "max", name: string) => (
    <input
      type="number" min={0} inputMode="numeric" className="filter w-20!" placeholder={name} aria-label={`${label}, ${name.toLowerCase()}`}
      value={value[end] ?? ""}
      onChange={(e) => onChange({ ...value, [end]: Number.isNaN(e.target.valueAsNumber) ? undefined : Math.max(0, Math.min(99_999, Math.trunc(e.target.valueAsNumber))) })}
    />
  );
  return <div className="flex items-center gap-2"><span className="w-24 shrink-0 text-muted">{label}</span>{box("min", "Min")}<span className="text-muted">to</span>{box("max", "Max")}</div>;
}
