import { CardImage } from "./card-image";

/** The picture for a pile of cards: its first three, with empty frames when there are fewer. */
export const ThreeCards = ({ ids: [first, second, third] }: { ids: number[] }) => (
  <span className="grid grid-cols-3 gap-1">
    {[first, second, third].map((id, i) => (id ? <CardImage key={i} cardId={id} /> : <span key={i} className="aspect-[59/86] rounded-[4%] border border-dashed border-line" />))}
  </span>
);
