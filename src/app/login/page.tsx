import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, hasDevLogin, hasGoogle } from "@/core/auth";
import { SignIn } from "./sign-in";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login() {
  if (await currentUser()) redirect("/collection");
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-5 py-10">
      <div>
        <h1>Card collection</h1>
        <p className="mt-2 text-muted">Keep track of your cards, where they are, and which ones your friends can lend you.</p>
      </div>
      <SignIn google={hasGoogle} dev={hasDevLogin} />
    </main>
  );
}
