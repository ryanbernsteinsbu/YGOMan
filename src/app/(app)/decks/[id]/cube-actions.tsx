"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { copyDeck, createDraft } from "@/app/actions";
import { useAction } from "@/components/use-action";

export function CubeActions({ id, mine }: { id: number; mine: boolean }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <button className="btn-main" disabled={pending} onClick={() => run(() => createDraft(id), (token) => router.push(`/draft/${token}`))}>Start a draft</button>
      <Link className="btn" href={`/cubes/${id}/cards`}>Do I have the cards?</Link>
      {!mine && <button className="btn" disabled={pending} onClick={() => run(() => copyDeck(id), (copy) => router.push(`/cubes/${copy}`))}>Copy to my cubes</button>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
