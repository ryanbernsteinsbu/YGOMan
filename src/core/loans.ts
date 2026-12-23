import { aliasedTable, and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { card, copy, loan, type loanStatus, printing, user } from "@/db/schema";
import { visibleTo } from "./collection";
import { UserError } from "./errors";

export type LoanStatus = (typeof loanStatus.enumValues)[number];

export async function requestLoan(db: Db, borrowerId: string, copyIds: number[], dueOn: string | null) {
  await db.transaction(async (tx) => {
    const free = await tx.select({ id: copy.id }).from(copy).where(and(
      inArray(copy.id, copyIds),
      visibleTo(tx, borrowerId),
      sql`${copy.ownerId} <> ${borrowerId}`,
      eq(copy.holderId, copy.ownerId),
      sql`not exists (select 1 from ${loan} where ${loan.copyId} = ${copy.id} and (
        ${loan.status} in ('approved', 'active') or (${loan.status} = 'requested' and ${loan.borrowerId} = ${borrowerId})))`,
    ));
    if (free.length !== copyIds.length) {
      throw new UserError("Not all of those are free. They may be lent out, promised, or already requested by you.");
    }
    await tx.insert(loan).values(copyIds.map((copyId) => ({ copyId, borrowerId, dueOn })));
  });
}

type Role = "owner" | "borrower";
const STEPS = {
  approve: { from: ["requested"], to: "approved", by: ["owner"] },
  decline: { from: ["requested"], to: "declined", by: ["owner"] },
  cancel: { from: ["requested", "approved"], to: "cancelled", by: ["borrower"] },
  withdraw: { from: ["approved"], to: "cancelled", by: ["owner"] },
  handOver: { from: ["approved"], to: "active", by: ["owner"] },
  returned: { from: ["active"], to: "returned", by: ["owner"] },
} satisfies Record<string, { from: LoanStatus[]; to: LoanStatus; by: Role[] }>;
export type LoanStep = keyof typeof STEPS;
export const LOAN_STEPS = Object.keys(STEPS) as [LoanStep, ...LoanStep[]];

/** The steps this person can take on a loan right now. */
export const stepsFor = (status: LoanStatus, role: Role) =>
  LOAN_STEPS.filter((s) => (STEPS[s].from as LoanStatus[]).includes(status) && (STEPS[s].by as Role[]).includes(role));

export async function moveLoan(db: Db, userId: string, loanId: number, step: LoanStep) {
  await db.transaction(async (tx) => {
    // Lock the card, not only the loan: two requests for one card are two loans.
    const [row] = await tx.select({ loan, copy }).from(loan).innerJoin(copy, eq(copy.id, loan.copyId))
      .where(eq(loan.id, loanId)).for("update");
    const role = row?.copy.ownerId === userId ? "owner" : row?.loan.borrowerId === userId ? "borrower" : null;
    if (!row || !role) throw new UserError("That loan doesn't exist.");
    if (!stepsFor(row.loan.status, role).includes(step)) {
      throw new UserError("That loan has already moved on. Reload to see where it is.");
    }
    if (step === "approve") {
      const [taken] = await tx.select({ id: loan.id }).from(loan)
        .where(and(eq(loan.copyId, row.copy.id), inArray(loan.status, ["approved", "active"])));
      if (taken) throw new UserError("That card is already promised to someone else.");
    }

    await tx.update(loan).set({
      status: STEPS[step].to,
      updatedAt: new Date(),
      ...(step === "handOver" && { fromLocationId: row.copy.locationId }),
    }).where(eq(loan.id, loanId));
    if (step === "handOver") {
      await tx.update(copy).set({ holderId: row.loan.borrowerId, locationId: null }).where(eq(copy.id, row.copy.id));
    }
    if (step === "returned") {
      await tx.update(copy).set({ holderId: userId, locationId: row.loan.fromLocationId }).where(eq(copy.id, row.copy.id));
    }
  });
}

const owner = aliasedTable(user, "owner");
const borrower = aliasedTable(user, "borrower");

/** Both sides always see their loans, even after a friendship ends. */
export const listLoans = (db: Db, userId: string) =>
  db.select({
    id: loan.id,
    status: loan.status,
    dueOn: loan.dueOn,
    updatedAt: loan.updatedAt,
    cardId: card.id,
    name: card.name,
    code: printing.code,
    variant: printing.variant,
    ownerId: copy.ownerId,
    ownerName: owner.name,
    borrowerName: borrower.name,
  }).from(loan)
    .innerJoin(copy, eq(copy.id, loan.copyId))
    .innerJoin(printing, eq(printing.id, copy.printingId))
    .innerJoin(card, eq(card.id, printing.cardId))
    .innerJoin(owner, eq(owner.id, copy.ownerId))
    .innerJoin(borrower, eq(borrower.id, loan.borrowerId))
    .where(or(eq(copy.ownerId, userId), eq(loan.borrowerId, userId)))
    .orderBy(desc(loan.updatedAt), desc(loan.id))
    .limit(200); // shortcut: older history is cut off, add paging when someone passes 200 loans

export const countLoanRequests = async (db: Db, ownerId: string) => {
  const [row] = await db.select({ n: count() }).from(loan).innerJoin(copy, eq(copy.id, loan.copyId))
    .where(and(eq(copy.ownerId, ownerId), eq(loan.status, "requested")));
  return row.n;
};
