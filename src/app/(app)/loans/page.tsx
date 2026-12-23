import type { Metadata } from "next";
import { moveLoan } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { CardImage } from "@/components/card-image";
import { PrintingName } from "@/components/card-search";
import { requireUser } from "@/core/auth";
import { listLoans, type LoanStatus, type LoanStep, stepsFor } from "@/core/loans";
import { db } from "@/db";

export const metadata: Metadata = { title: "Loans" };

const STEP_NAMES: Record<LoanStep, string> = {
  approve: "Approve", decline: "Decline", cancel: "Cancel", withdraw: "Take back approval", handOver: "I've handed it over", returned: "I've got it back",
};
const STATUS_NAMES: Record<LoanStatus, string> = {
  requested: "Waiting for an answer", approved: "Approved, not handed over yet", active: "Lent out", returned: "Returned", declined: "Declined", cancelled: "Cancelled",
};
const OPEN: LoanStatus[] = ["requested", "approved", "active"];

export default async function Loans() {
  const me = await requireUser();
  const loans = await listLoans(db, me.id);
  const open = loans.filter((l) => OPEN.includes(l.status));
  const sections = [
    { title: "Your cards", loans: open.filter((l) => l.ownerId === me.id), empty: "Nobody has asked for or borrowed your cards." },
    { title: "Cards you're borrowing", loans: open.filter((l) => l.ownerId !== me.id), empty: "Open a friend's card in the collection to ask for it." },
    { title: "History", loans: loans.filter((l) => !OPEN.includes(l.status)), empty: null },
  ];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <h1>Loans</h1>
      {sections.map((section) => (section.loans.length > 0 || section.empty) && (
        <section key={section.title} className="mt-8">
          <h2 className="font-semibold">{section.title}</h2>
          {section.loans.length === 0 && <p className="mt-2 text-muted">{section.empty}</p>}
          {section.loans.length > 0 && (
            <ul className="panel mt-2 divide-y divide-line">
              {section.loans.map((l) => {
                const mine = l.ownerId === me.id;
                const isOpen = OPEN.includes(l.status);
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-4 p-3">
                    <CardImage cardId={l.cardId} className="w-11" />
                    <span className="min-w-52 flex-1">
                      <span className="block font-medium">{l.name}</span>
                      <span className="block text-sm text-muted"><PrintingName {...l} label={null} /></span>
                      <span className="block text-sm">
                        {mine ? `To ${l.borrowerName}` : `From ${l.ownerName}`} · {STATUS_NAMES[l.status]}
                        {isOpen && l.dueOn && <span className={l.status === "active" && l.dueOn < today ? "text-danger" : ""}> · {l.dueOn < today ? "Was due" : "Due"} {l.dueOn}</span>}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      {stepsFor(l.status, mine ? "owner" : "borrower").map((step, i) => (
                        <ActionButton key={step} className={mine && i === 0 && step !== "withdraw" ? "btn-main" : "btn"} action={moveLoan.bind(null, l.id, step)}>{STEP_NAMES[step]}</ActionButton>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
