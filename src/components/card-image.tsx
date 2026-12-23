/** Card art in a fixed frame, so lists don't jump while images load. The name is always shown beside it. */
export function CardImage({ cardId, size = "thumb", className = "" }: {
  cardId: number; size?: "thumb" | "full"; className?: string;
}) {
  return (
    <span className={`block aspect-[59/86] shrink-0 overflow-hidden rounded-[4%] bg-line ${className}`}>
      <img src={`/api/cards/${cardId}/image?size=${size}`} alt="" loading="lazy" className="size-full object-cover" />
    </span>
  );
}
