import type { ListFormat } from "../types";

// Both formats hold passcodes only. They don't say which printing a card is.
const ZONES = ["main", "extra", "side"] as const;

/** A text file: one passcode a line, under #main, #extra and !side. */
export const ydk: ListFormat = {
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
  write: ({ main = [], extra = [], side = [] }) =>
    ["#main", ...main, "#extra", ...extra, "!side", ...side, ""].join("\n"),
};

/** A link: ydke://main!extra!side! with each part a base64 run of 32-bit passcodes. */
export const ydke: ListFormat = {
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
  write: (list) => `ydke://${ZONES.map((zone) => {
    const ids = list[zone] ?? [];
    const bytes = Buffer.alloc(ids.length * 4);
    ids.forEach((id, n) => bytes.writeUInt32LE(Number(id), n * 4));
    return `${bytes.toString("base64")}!`;
  }).join("")}`,
};
