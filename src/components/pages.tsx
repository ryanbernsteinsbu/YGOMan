import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "./link";
import type { ComponentProps } from "react";

export function Pages({ page, pages, label, href }: {
  page: number; pages: number; label: string; href: (page: number) => ComponentProps<typeof Link>["href"];
}) {
  if (pages <= 1 && page <= 1) return null;
  return (
    <nav aria-label={label} className="mt-4 flex items-center justify-center gap-3 text-sm">
      {page > 1 && <Link className="btn" scroll={false} href={href(page - 1)}><ChevronLeft />Previous</Link>}
      <span className="text-muted tabular-nums">Page {page} of {Math.max(pages, 1)}</span>
      {page < pages && <Link className="btn" scroll={false} href={href(page + 1)}>Next<ChevronRight /></Link>}
    </nav>
  );
}
