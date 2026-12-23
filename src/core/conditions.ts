// Also used in the browser, so this file must not import the database.

export const CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"] as const;
export type Condition = (typeof CONDITIONS)[number];

/** TCGplayer lists some printings without prices, which leaves their edition unknown. */
export const finishesOf = (prices: Record<string, number | null>) => {
  const finishes = Object.keys(prices);
  return finishes.length ? finishes : ["Normal"];
};

/** The lowest known price, or Infinity if there is none. */
export const cheapest = (prices: Record<string, number | null>) =>
  Math.min(...Object.values(prices).flatMap((p) => p ?? []));
