import { Bookmark, BookmarkCheck } from "lucide-react";
import { saveReplay } from "@/app/actions";
import { ActionButton } from "./action-button";

/** Keeps a replay for good. `expired` means nothing else keeps it, so letting go deletes it. */
export const SaveReplay = ({ token, saved, expired }: { token: string; saved: boolean; expired: boolean }) => (
  <ActionButton action={saveReplay.bind(null, token, !saved)} confirm={saved && expired ? "This game is older than a week, so its replay will be deleted now. Go on?" : undefined}>
    {saved ? <BookmarkCheck /> : <Bookmark />}{saved ? "Saved" : "Save"}
  </ActionButton>
);
