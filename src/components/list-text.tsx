"use client";

import { Import } from "lucide-react";

export interface ListFormatInfo { game: string; id: string; name: string; extension: string | null }

/** Downloads a list as a file, or copies it if its format has no file. */
export async function saveListText(text: string, name: string, extension: string | null) {
  if (extension) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    Object.assign(document.createElement("a"), { href: url, download: `${name}.${extension}` }).click();
    URL.revokeObjectURL(url);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt("Copy this:", text); // browsers only allow clipboard access over HTTPS
  }
}

/** Takes a deck list as a file or as pasted text. */
export function ListInput({ text, onText, pending, submit, onRead }: {
  text: string; onText: (text: string) => void; pending: boolean; submit: string; onRead: (text: string) => void;
}) {
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); onRead(text); }}>
      <label className="label">Choose a .ydk or .csv file
        <input
          type="file"
          accept=".ydk,.csv,text/plain"
          className="field w-full"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same file can be chosen again
            if (file) { const content = await file.text(); onText(content); onRead(content); }
          }}
        />
      </label>
      <label className="label">Or paste a YDKE link or the file&apos;s text
        <textarea className="field font-mono text-sm!" rows={3} required spellCheck={false} placeholder="ydke://…" value={text} onChange={(e) => onText(e.target.value)} />
      </label>
      <button className="btn justify-self-start" disabled={pending}><Import />{submit}</button>
    </form>
  );
}
