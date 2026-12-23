/** Card art in a fixed frame, so lists don't jump while images load. The name is always shown beside it. */
export function CardImage({ cardId, size = "thumb", sizes, className = "" }: {
  cardId: number; size?: "thumb" | "full"; className?: string;
  /** How wide it will be drawn, if that varies. The browser then takes the large file only where the small one would blur. */
  sizes?: string;
}) {
  const url = (file: string) => `/api/cards/${cardId}/image?size=${file}`;
  return (
    <span className={`block aspect-[59/86] shrink-0 overflow-hidden rounded-[4%] bg-line ${className}`}>
      <img src={url(size)} srcSet={sizes && `${url("thumb")} 268w, ${url("full")} 813w`} sizes={sizes} alt="" loading="lazy" className="size-full object-cover" />
    </span>
  );
}
