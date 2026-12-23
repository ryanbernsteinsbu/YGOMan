import type { YgoAttributes } from "./index";

// Guesses deck flags from a card's text. Official wording is strict enough for patterns to work,
// but these are only suggestions: rules can't know what a deck does with a card.
// shortcut: "2 card starter", "Engine requirement" and the "Going" flags depend on the deck, so they are never guessed.

const MAX_FLAGS = 3; // more than this says nothing at a glance
const FROM_HAND = /(discard|send|tribute|reveal|banish|special summon) (both )?this card (and [^.;]* )?(in|from) your hand|discard this card/;

/** The most telling flags first. */
export function suggestFlags(a: YgoAttributes): string[] {
  if (a.kind === "Other") return [];
  // Old cards say "Graveyard", and today's say "GY".
  const text = a.text.toLowerCase().replaceAll("graveyard", "gy").replaceAll("’", "'");
  const effects = text.split(/(?<=\.)\s+|\n+/);
  /** Whether one single effect matches every pattern. */
  const effect = (...all: RegExp[]) => effects.some((e) => all.every((r) => r.test(e)));

  const monster = a.kind === "Monster";
  const extra = /^(fusion|synchro|xyz|link)/.test(a.frame);
  const lasting = !monster && /Continuous|Field/.test(a.race);
  const trapFromHand = a.kind === "Trap" && effect(/activate this card from your hand/, /^[^"]*$/); // quotes mean it needs its own archetype

  const handTrap = trapFromHand || (monster && !extra && (
    effect(FROM_HAND, /quick effect|either player's turn|opponent's turn/, /opponent|activate[sd]|battle|this turn|next turn/)
    || effect(FROM_HAND, /opponent's monster declares|when your opponent|if your opponent (normal|special)|when you take (battle )?damage/)
    || (effect(FROM_HAND) && text.includes("this is a quick effect"))));
  const wipe = effect(/(destroy|banish|return|send|shuffle|tribut\w+|negate the effects of) (all|as many) [^.;]*(your opponent (currently )?controls|on the field|opponent's (monster zone|side of the field))/)
    || effect(/(destroy|banish|return|send|shuffle) all your opponent's/)
    || effect(/change all [^.;]*face-down/);
  const breaker = !lasting && (a.kind !== "Trap" || trapFromHand) && (wipe
    || effect(/negate the effects of (all )?face-up [^.;]*your opponent/)
    || effect(/that many [^.]*your opponent controls/, /effects are negated|destroy|banish/)
    || effect(/tribut\w+ (all|\d) [^.;,]*(they control|your opponent controls|either side of the field)|tributes from either side/)
    || effect(/(make your opponent|opponent must) (banish|send)/)
    || effect(/fusion summon[^.]*either field/)
    || (a.kind === "Spell" && effect(/take control of/)));
  const drain = lasting && effect(/negate the effects of all/);
  const negate = !drain && effect(/negate (the|that) (activation|effect|summon)|negate (its|their) effects?/);
  const floodgate = effect(/neither player can|your opponent cannot (activate|special summon|normal|add|draw|set)|^(monsters|players) cannot|(cards?|traps?|spells?|effects) [^.;]*cannot be activated|is banished instead/, /^(?!.*(in response|this turn|this card's activation))/)
    || drain;
  const search = effect(/add [^.;]*from your (main )?deck[^.;]*to your hand|from your (main )?deck[^.]*add it to your hand/);
  const fromDeck = effect(/special summon [^.;]*from your (hand or )?(main )?deck|from your (hand, )?(or )?deck[^.;]*as (fusion )?material/);
  const starts = effect(/(if|when) this card is normal/) && (a.level ?? 9) <= 4;
  const removal = effect(/(destroy|banish|return|send|shuffle) (it|them|that|1|2|up to|both)/, /on the field|your opponent controls/);
  const protection = effect(/cannot be (destroyed|targeted)|cannot target|unaffected by/);
  const recovery = effect(/(add|return|shuffle|set|special summon) [^.;]*from (your|either) (hand or )?gy|in (your|either) gy[^.]*(add|return|shuffle|special summon) (it|that|them)/);

  const guesses: [string, boolean][] = [
    ["Hand trap", handTrap],
    ["Board breaker", breaker],
    ["1 card starter", !extra && (monster ? starts && (search || fromDeck) : a.kind === "Spell" && fromDeck)],
    ["Boss monster", monster && ((a.atk ?? 0) >= 2500 || a.atk === -1) && (extra || (a.level ?? 0) >= 7) && (negate || protection || breaker)],
    ["Searcher", search],
    ["Floodgate", floodgate],
    ["Negate", negate],
    ["Extender", monster && !extra && !handTrap && effect(/special summon this card/) && !effect(/cannot be (normal|special) summoned/)],
    ["Removal", (removal || (wipe && !lasting)) && !breaker],
    ["Draw", effect(/(?<!opponent )\bdraw (\d|cards? )/)],
    ["Recovery", recovery],
    ["Protection", protection],
    ["Brick", monster && !extra && a.tags.includes("Normal")],
  ];
  return guesses.flatMap(([flag, fits]) => (fits ? [flag] : [])).slice(0, MAX_FLAGS);
}
