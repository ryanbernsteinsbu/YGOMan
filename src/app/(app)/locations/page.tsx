import { Eye, EyeOff, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { deleteLocation, setLocationHidden } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { requireUser } from "@/core/auth";
import { listLocations } from "@/core/collection";
import { db } from "@/db";
import { AddLocation } from "./add-location";

export const metadata: Metadata = { title: "Locations" };

export default async function Locations() {
  const me = await requireUser();
  const locations = await listLocations(db, me.id);
  return (
    <>
      <h1>Locations</h1>
      <p className="mt-2 max-w-prose text-muted">Anywhere you keep cards: a house, a binder, a page, a deck box. One location can sit inside another.</p>
      <div className="mt-5"><AddLocation locations={locations} /></div>
      {locations.length > 0 && (
        <ul className="panel mt-6 divide-y divide-line">
          {locations.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <span>
                <Link className="link font-medium" href={`/collection?owner=all&location=${l.id}`}>{l.path}</Link>
                <span className="block text-sm text-muted">
                  {l.cards === 1 ? "1 card" : `${l.cards} cards`}
                  {l.hidden && " · Hidden from friends"}
                  {l.hiddenByParent && " · Hidden, because the location it's in is hidden"}
                </span>
              </span>
              <span className="flex gap-2">
                <ActionButton action={setLocationHidden.bind(null, l.id, !l.hidden)}>{l.hidden ? <Eye /> : <EyeOff />}{l.hidden ? "Show to friends" : "Hide from friends"}</ActionButton>
                <ActionButton action={deleteLocation.bind(null, l.id)} confirm={`Delete ${l.path}?`}><Trash2 />Delete</ActionButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
