import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ThemeButton } from "@/components/theme-button";
import { currentUser, hasDevLogin, hasGoogle } from "@/core/auth";
import { SignIn } from "./sign-in";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  // Only draft and duel links bring people back, so a link can't send them to another site.
  const after = typeof next === "string" && /^\/(draft|duel)\/[\w-]+$/.test(next) ? next : "/collection";
  if (await currentUser()) redirect(after);
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-5 py-10">
      <div>
        <div className="flex items-center justify-between"><h1>Card collection</h1><ThemeButton /></div>
        <p className="mt-2 text-muted">Keep track of your cards, where they are, and which ones your friends can lend you.</p>
      </div>
      <SignIn google={hasGoogle} dev={hasDevLogin} after={after} />
    </main>
  );
}
