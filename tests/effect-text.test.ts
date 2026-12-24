import { expect, test } from "vitest";
import { findEffect } from "@/app/duel/[token]/effect-text";

const read = (text: string, name: string, place: string, more = {}) => { const at = findEffect(text, { name, place, ...more }); return at && text.slice(...at); };

test("finds the effect in a card's text by its name and by where the card is", () => {
  const ash = `If this card is Normal or Special Summoned: You can add 1 Level 1 FIRE monster from your Deck to your hand. You can send 2 face-up cards you control to the GY, including this card; Special Summon 1 "Snake-Eye" monster from your hand or Deck, except "Snake-Eye Ash". You can only use each effect of "Snake-Eye Ash" once per turn.`;
  expect(read(ash, "Search 1 Level 1 FIRE monster", "field", { nth: 0 })).toMatch(/^If this card is Normal .* to your hand\.$/);
  expect(read(ash, 'Special Summon 1 "Snake-Eye" from your hand or Deck', "field", { nth: 1 })).toMatch(/^You can send 2 .* except "Snake-Eye Ash"\.$/);
  expect(read(ash, "", "field", { triggers: true })).toMatch(/^If this card is Normal/); // the engine often gives no name to what triggers
  expect(read(ash, "", "field")).toBeNull(); // rather nothing than a guess

  const spell = "Send 1 monster from your Deck to the GY. You can banish this card from your GY; draw 1 card. You can only use this effect once per turn.";
  expect(read(spell, "Activate", "grave")).toBe("You can banish this card from your GY; draw 1 card.");
});

test("choices belong to their effect, unless each is an effect of its own", () => {
  const stratos = `When this card is Normal or Special Summoned: You can activate 1 of these effects.\n● Destroy Spells/Traps on the field.\n● Add 1 "HERO" monster from your Deck to your hand.`;
  expect(read(stratos, "Activate 1 of these effects", "field")).toBe(stratos);
  const either = `● When a Spell is activated: Negate it.\n● During the End Phase: Draw 1 card.\nYou can only control 1 "No. 5: Dr. X".`;
  expect(read(either, "Draw 1 card", "field")).toBe("● During the End Phase: Draw 1 card.");
  expect(read("Draw 2 cards.", "Activate", "hand")).toBe("Draw 2 cards.");
});
