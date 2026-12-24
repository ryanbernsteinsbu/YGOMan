// Finds the part of a card's text that a chosen effect is written in. The engine only gives an effect a short name, such as
// "Special Summon from the Deck", so this goes by the words they share and by where the card is.

/** Words that say nothing about which effect it is. */
const COMMON = new Set("a an the of or and to in on your you can this that card cards it its 1 from with by effect effects activate".split(" "));
const words = (text: string) => new Set((text.toLowerCase().replace(/graveyard/g, "gy").replace(/\bsearch\b/g, "add deck hand").replace(/\bmill\b/g, "send top deck gy").match(/[a-z0-9]+/g) ?? []).map((w) => w.replace(/(?<=..)(ing|ed|es|s|e)$/, "")).filter((w) => !COMMON.has(w)));

/** Limits, and what only follows from an effect. */
const NOT_AN_EFFECT = /^\(?(you can only (use|activate|special summon|control)|you cannot|your opponent cannot|neither player|this card('s name)? (is|cannot|gains)|cannot be|must )/i;
const TRIGGERS = /^(● ?)?(once per turn, )?(if|when|each time|during|at the|flip)\b/i;
/** Says that the card does it from here. */
const HERE: Record<string, RegExp> = {
  hand: /(this card|it) (from|in) your hand|(discard|reveal) this card|this card is (in your hand|discarded)|if (this card|it) is drawn/i,
  grave: /(banish|summon|return|add|shuffle|set|equip|place|target)[^:;]* this card (from|in) (your|the) (gy|graveyard)|this card is (sent|in)[^:;.]* (gy|graveyard)|this card (is|was) (destroyed|tributed|sent)|if this card is in your gy|this card (from|in) (your|the) (gy|graveyard)/i,
  banished: /this card is banished|this banished card|this card (is|was)[^:;.]* banished/i,
};

export interface EffectClue {
  name: string;
  /** Where the card is: a pile, or anything else for the field. */
  place: string;
  /** The effect's number on the card. Those mostly follow the text, but not always, so it only decides between equals. */
  nth?: number | null;
  /** It triggers now. */
  triggers?: boolean;
}

/** Where the effect stands in the text: from and to. null if that isn't clear. */
export function findEffect(text: string, { name, place, nth, triggers }: EffectClue): [number, number] | null {
  // Names of cards can hold anything, so what is in quotes doesn't count. Everything keeps its place.
  const plain = text.replace(/"[^"\n]*"/g, (quoted) => `"${"_".repeat(quoted.length - 2)}"`);
  const parts: { from: number; to: number }[] = [];
  for (const { 0: found, index } of plain.matchAll(/[^\s](?:[^.\n]|\.(?!\)?(?:\s|$)))*(?:\.\)?)?/g)) {
    const last = parts.at(-1);
    if (last && found.startsWith("●") && !found.includes(":")) last.to = index + found.length; // one of the things an effect can do
    else parts.push({ from: index, to: index + found.length });
  }
  const effects = parts.filter(({ from, to }) => /[:;]/.test(plain.slice(from, to)) && !NOT_AN_EFFECT.test(plain.slice(from, to)));
  const able = effects.length ? effects : parts.filter(({ from, to }) => !NOT_AN_EFFECT.test(plain.slice(from, to)));
  if (able.length < 2) return able[0] ? [able[0].from, able[0].to] : null;

  const wanted = words(name);
  const scores = able.map(({ from, to }, i) => {
    const part = text.slice(from, to);
    const has = words(part);
    const elsewhere = Object.entries(HERE).some(([pile, says]) => pile !== place && says.test(part));
    return 2 * [...wanted].filter((w) => has.has(w)).length / Math.max(1, wanted.size) + (HERE[place]?.test(part) ? 1.5 : 0) - (elsewhere && !HERE[place]?.test(part) ? 1 : 0) + (i === nth ? 0.3 : 0) + (triggers && TRIGGERS.test(part) ? 0.5 : 0);
  });
  const best = Math.max(...scores);
  const at = scores.indexOf(best);
  return scores.lastIndexOf(best) === at ? [able[at].from, able[at].to] : null;
}
