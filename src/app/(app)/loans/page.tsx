import { Check, Handshake, Undo2, X } from "lucide-react";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import { moveLoan } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { CardImage } from "@/components/card-image";
import { PrintingName } from "@/components/card-search";
import { DueDate } from "@/components/due-date";
import { Pages } from "@/components/pages";
import { requireUser } from "@/core/auth";
import { positive } from "@/core/filter-params";
import { listLoans, LOAN_SECTIONS, type LoanSection, type LoanStatus, type LoanStep, stepsFor } from "@/core/loans";
import { db } from "@/db";

export const metadata: Metadata = { title: "Loans" };

const STEP_NAMES: Record<LoanStep, string> = {
  approve: "Approve", decline: "Decline", cancel: "Cancel", withdraw: "Take back approval", handOver: "I've handed it over", returned: "I've got it back",
};
const STEP_ICONS: Record<LoanStep, ReactNode> = { approve: <Check />, decline: <X />, cancel: <X />, withdraw: <Undo2 />, handOver: <Handshake />, returned: <Check /> };
const STATUS_NAMES: Record<LoanStatus, string> = {
  requested: "Waiting for an answer", approved: "Approved, not handed over yet", active: "Lent out", returned: "Returned", declined: "Declined", cancelled: "Cancelled",
};
const SECTIONS: Record<LoanSection, { title: string; empty: string | null }> = {
  lending: { title: "Your cards", empty: "Nobody has asked for or borrowed your cards." },
  borrowing: { title: "Cards you're borrowing", empty: "Open a friend's card in the collection to ask for it." },
  history: { title: "History", empty: null },
};

export default async function Loans({ searchParams }: PageProps<"/loans">) {
  const me = await requireUser();
  const params = await searchParams;
  const sections = await Promise.all(LOAN_SECTIONS.map(async (key) => {
    const wanted = params[key];
    return { key, ...SECTIONS[key], ...await listLoans(db, me.id, key, positive(typeof wanted === "string" ? wanted : undefined)) };
  }));
  // Each section keeps its place while another one turns its page.
  const pages = Object.fromEntries(sections.filter((s) => s.page > 1).map((s) => [s.key, s.page]));

  return (
    <>
      <h1>Loans</h1>
      {sections.map((section) => (section.total > 0 || section.empty) && (
        <section key={section.key} className="mt-8">
          <h2 className="font-semibold">{section.title}{section.total > 0 && <span className="ml-2 font-normal text-muted tabular-nums">{section.total}</span>}</h2>
          {section.total === 0 && <p className="mt-2 text-muted">{section.empty}</p>}
          {section.total > 0 && (
            <ul className="panel mt-2 divide-y divide-line">
              {section.rows.map((l) => {
                const mine = l.ownerId === me.id;
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-4 p-3">
                    <CardImage cardId={l.cardId} className="w-11" />
                    <span className="min-w-52 flex-1">
                      <span className="block font-medium">{l.name}</span>
                      <span className="block text-sm text-muted"><PrintingName {...l} /></span>
                      <span className="block text-sm">
                        {mine ? `To ${l.borrowerName}` : `From ${l.ownerName}`} · {STATUS_NAMES[l.status]}
                        {section.key !== "history" && l.dueOn && <> · <DueDate date={l.dueOn} lent={l.status === "active"} /></>}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      {stepsFor(l.status, mine ? "owner" : "borrower").map((step, i) => (
                        <ActionButton key={step} className={mine && i === 0 && step !== "withdraw" ? "btn-main" : "btn"} action={moveLoan.bind(null, l.id, step)}>{STEP_ICONS[step]}{STEP_NAMES[step]}</ActionButton>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <Pages page={section.page} pages={section.pages} label={`Pages of ${section.title.toLowerCase()}`} href={(n) => ({ pathname: "/loans", query: { ...pages, [section.key]: n } })} />
        </section>
      ))}
    </>
  );
}
