import { Invites } from "@/components/invites";
import { Nav } from "@/components/nav";
import { SignOut } from "@/components/sign-out";
import { ThemeButton } from "@/components/theme-button";
import { requireUser } from "@/core/auth";
import { listInvites } from "@/core/drafts";
import { listDuelInvites } from "@/core/duels";
import { listFriends, markOnline } from "@/core/friends";
import { countLoanRequests } from "@/core/loans";
import { db } from "@/db";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const me = await requireUser();
  const [{ incoming }, requests, drafts, duels] = await Promise.all([listFriends(db, me.id), countLoanRequests(db, me.id), listInvites(db, me.id), listDuelInvites(db, me.id), markOnline(db, me.id)]);
  return (
    // Pages that mark something data-wide, like the deckbuilder, use the whole window.
    <div className="group/page">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[90rem] flex-wrap group-has-data-wide/page:max-w-none items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
          <Nav badges={{ "/friends": incoming.length, "/loans": requests, "/cubes": drafts.length, "/duel": duels.length }} />
          <div className="flex items-center gap-3 text-sm"><span className="text-muted">{me.name}</span><ThemeButton /><SignOut /></div>
        </div>
      </header>
      <main className="mx-auto max-w-[90rem] px-4 py-8 group-has-data-wide/page:max-w-none">{children}</main>
      <Invites invites={[...drafts.map((d) => ({ ...d, kind: "draft" as const })), ...duels.map((d) => ({ ...d, name: null, kind: "duel" as const }))]} />
    </div>
  );
}
