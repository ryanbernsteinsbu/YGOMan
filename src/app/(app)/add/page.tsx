import type { Metadata } from "next";
import { requireUser } from "@/core/auth";
import { listLocations } from "@/core/collection";
import { db } from "@/db";
import { AddCards } from "./add-cards";

export const metadata: Metadata = { title: "Add cards" };

export default async function Add() {
  const me = await requireUser();
  return <AddCards locations={await listLocations(db, me.id)} />;
}
