import type { CardList, ListFormat } from "../types";

// These formats name cards by passcode. They don't say which printing a card is.
const ZONES = ["main", "extra", "side"] as const;

/** A text file: one passcode a line, under #main, #extra and !side. */
export const ydk = {
  id: "ydk",
  name: "YDK",
  extension: "ydk",
  parse(text) {
    if (!/^\s*[#!](main|extra|side)\s*$/im.test(text)) return null;
    const list = { main: [], extra: [], side: [] } as Record<(typeof ZONES)[number], string[]>;
    let zone: (typeof ZONES)[number] = "main";
    for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
      const heading = line.match(/^[#!](main|extra|side)$/i);
      if (heading) zone = heading[1].toLowerCase() as typeof zone;
      else if (/^\d+$/.test(line)) list[zone].push(String(Number(line))); // some files pad with zeros
    }
    return list;
  },
  write: ({ main = [], extra = [], side = [] }: CardList) =>
    ["#main", ...main, "#extra", ...extra, "!side", ...side, ""].join("\n"),
} satisfies ListFormat;

/** A link: ydke://main!extra!side! with each part a base64 run of 32-bit passcodes. */
export const ydke = {
  id: "ydke",
  name: "YDKE",
  extension: null,
  parse(text) {
    const parts = text.trim().match(/^ydke:\/\/([\w+/=-]*)!([\w+/=-]*)!([\w+/=-]*)!?$/)?.slice(1);
    if (!parts) return null;
    return Object.fromEntries(ZONES.map((zone, i) => {
      const bytes = Buffer.from(parts[i], "base64");
      return [zone, Array.from({ length: Math.floor(bytes.length / 4) }, (_, n) => String(bytes.readUInt32LE(n * 4)))];
    }));
  },
  write: (list: CardList) => `ydke://${ZONES.map((zone) => {
    const ids = list[zone] ?? [];
    const bytes = Buffer.alloc(ids.length * 4);
    ids.forEach((id, n) => bytes.writeUInt32LE(Number(id), n * 4));
    return `${bytes.toString("base64")}!`;
  }).join("")}`,
} satisfies ListFormat;

/** Cube lists: passcode,"name",type,copies. Whoever reads the list sorts out the extra deck. */
export const csv = {
  id: "csv",
  name: "CSV",
  extension: "csv",
  parse(text) {
    const field = '(?:"(?:[^"]|"")*"|[^",]*)';
    const row = new RegExp(`^"?(\\d+)"?,${field},${field},"?(\\d{1,2})"?$`);
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rows = lines.map((l) => l.match(row));
    // The first line may name the columns. Any other line that doesn't fit means this is some other kind of file.
    if (!rows.some(Boolean) || rows.slice(1).some((r) => !r)) return null;
    return { main: rows.flatMap((r) => (r ? Array<string>(Number(r[2])).fill(String(Number(r[1]))) : [])) };
  },
} satisfies ListFormat;
