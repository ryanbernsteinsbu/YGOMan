import { Check, Library, RefreshCw, Swords, UserMinus, X } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { acceptFriend, removeFriend, resetFriendCode } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Refresh } from "@/components/refresh";
import { requireUser } from "@/core/auth";
import { getFriendCode, listFriends } from "@/core/friends";
import { db } from "@/db";
import { AddFriend } from "./add-friend";

export const metadata: Metadata = { title: "Friends" };

export default async function Friends() {
  const me = await requireUser();
  const [code, { friends, incoming, outgoing }] = await Promise.all([getFriendCode(db, me.id), listFriends(db, me.id)]);
  return (
    <>
      <h1>Friends</h1>
      <Refresh seconds={10} />
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <section className="panel p-5">
          <h2 className="font-semibold">Your friend code</h2>
          <p className="my-3 select-all font-mono text-3xl tracking-wider">{code.slice(0, 4)}-{code.slice(4)}</p>
          <p className="mb-4 text-sm text-muted">Friends enter this to ask you. They see your cards only after you accept.</p>
          <ActionButton action={resetFriendCode} confirm="Get a new code? The old one stops working. Your friends stay your friends."><RefreshCw />Get a new code</ActionButton>
        </section>
        <section className="panel p-5">
          <h2 className="mb-3 font-semibold">Add a friend</h2>
          <AddFriend />
        </section>
      </div>

      {incoming.length > 0 && (
        <People title="Waiting for your answer" people={incoming} actions={(id) => (
          <>
            <ActionButton className="btn-main" action={acceptFriend.bind(null, id)}><Check />Accept</ActionButton>
            <ActionButton action={removeFriend.bind(null, id)}><X />Decline</ActionButton>
          </>
        )} />
      )}
      {friends.length > 0
        ? (
          <People title="Your friends" people={friends} actions={(id, name, userId) => (
            <>
              <Link className="btn-main" href={`/duel?friend=${userId}`}><Swords />Duel</Link>
              <Link className="btn" href={`/friends/${userId}`}><Library />See cards</Link>
              <ActionButton action={removeFriend.bind(null, id)} confirm={`Remove ${name}? You won't see each other's cards. Loans already agreed stay on record.`}><UserMinus />Remove</ActionButton>
            </>
          )} />
        )
        : <p className="mt-8 text-muted">No friends added yet. Send someone your code, or enter theirs.</p>}
      {outgoing.length > 0 && (
        <People title="Requests you've sent" people={outgoing} actions={(id) => <ActionButton action={removeFriend.bind(null, id)}><X />Withdraw</ActionButton>} />
      )}
    </>
  );
}

function People({ title, people, actions }: {
  title: string;
  people: { friendshipId: number; id: string; name: string; accepted: boolean; online: boolean }[];
  actions: (friendshipId: number, name: string, userId: string) => React.ReactNode;
}) {
  return (
    <section className="mt-8">
      <h2 className="font-semibold">{title}</h2>
      <ul className="panel mt-2 divide-y divide-line">
        {people.map((p) => (
          <li key={p.friendshipId} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <span className="flex items-center gap-2 font-medium">{p.name}{p.accepted && <span className="flex items-center gap-1.5 text-sm font-normal text-muted"><span aria-hidden className={`size-2.5 rounded-full ${p.online ? "bg-[#1f9d4c]" : "border border-muted"}`} />{p.online ? "Online" : "Offline"}</span>}</span>
            <span className="flex flex-wrap gap-2">{actions(p.friendshipId, p.name, p.id)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
