# Card collection manager: design

Status: draft, 2026-12-23. No code written yet.

## Scope

About 5 users, Yu-Gi-Oh first, Magic next. Runs on a small cloud server.

**In the first version:** accounts, friend codes, card catalogue, collection, locations, loans, decks with availability, several YGO formats and banlists.

**Not now:**
- Scanner. The owner plans to train an image model later. See "Adding cards".
- Any Magic code. The design only has to leave room for it.
- Non-English cards.

**Still open:** the deckbuilder's features and screens. Only its data model is settled here.

## Main ideas

1. **One record per physical card.** Lending, moving or reserving one copy never means splitting a quantity. The UI groups identical copies ("Ash Blossom x3").
2. **Owner, holder and location are separate.** A lent card keeps its owner, its holder is the borrower, and its location is one of the holder's locations.
3. **The core never mentions a specific game.** Everything game-specific lives in a game module.

## Data model

| Table | Key fields |
|---|---|
| `user` | username, password hash, friend code |
| `friendship` | user A, user B, status (pending, accepted), requested by |
| `card` | game, external id, name, copy key, `attributes` (JSON, checked by the game module) |
| `printing` | card, set code, collector code, variant, image, price |
| `location` | user, parent location, name, hidden |
| `copy` | printing, owner, holder, location, condition, edition, notes, hidden |
| `loan` | lender, borrower, status, due date |
| `loan_item` | loan, copy, returned at |
| `deck` | user, game, format, name, status (idea, built), shared |
| `deck_entry` | deck, zone, card, quantity |
| `deck_copy` | deck, copy. A copy can be in at most one built deck |
| `restriction_list` | game, name, effective date, source |
| `restriction_entry` | list, card, max copies or points |

Notes:
- `variant` is deliberately generic: rarity in Yu-Gi-Oh, foil or nonfoil in Magic. In both games one collector code can cover several variants.
- `copy key` identifies cards that share a copy limit. In Yu-Gi-Oh, "Harpie Lady 1" counts as "Harpie Lady".
- Deck entries point at cards, not printings, so any printing you own satisfies them.

## Friends and privacy

- Each user has a random friend code such as `K7QF-2MXR`, without easily confused characters. It can be regenerated, which stops the old one working.
- Entering a code sends a **request**; the other person must accept. A leaked code alone exposes nothing.
- Code lookups are rate limited.
- Friendships are pairwise. Friends of friends see nothing.
- Friends can see your cards. Only you can edit them or approve loans.
- Cards and whole locations can be hidden. Hidden cards are also left out of friends' deck availability.
- Decks are private unless shared. A friend's copy in a private deck shows only as "in use".
- Removing a friend hides both collections, but open loans stay visible to both people until closed.
- Every read of another user's data goes through one server-side visibility check, with tests for strangers, pending requests, friends, former friends and hidden cards.
- Sign-up needs an invite, because the server is on the public internet.

## Loans

`requested -> approved -> handed over -> returned`, or `declined` / `cancelled`.

- Approval reserves the copies. Handover changes the holder. Return changes it back.
- The borrower chooses where the card is kept. The owner sees who has it.

## Deck availability

For each card, copies are sorted into:

1. In this deck
2. Mine and free
3. Mine, but in another built deck
4. Mine, but lent out
5. A friend's and free (borrowable)
6. A friend's, but in use
7. Missing

## Game modules (open/closed)

Adding a game means adding one folder and one line in the registry. Core code, core tables and existing games do not change.

```ts
interface GameModule<Attrs> {
  id: string;                       // "ygo"
  name: string;
  attributes: ZodType<Attrs>;       // validates card.attributes
  catalog: CatalogSource<Attrs>;    // downloads cards and printings
  copyKey(card: Card<Attrs>): string;
  zones: ZoneDef<Attrs>[];          // Main, Extra, Side
  formats: FormatDef<Attrs>[];
  filters: FilterDef<Attrs>[];      // the search UI is generated from these
  deckCodecs: DeckCodec[];          // YDK import and export
}

interface FormatDef<Attrs> {
  id: string;
  name: string;
  rules: DeckRule<Attrs>[];
}

type DeckRule<Attrs> = (deck: DeckView<Attrs>, ctx: RuleContext) => Violation[];
```

A format is a list of small rules, so a new format is a new combination and not a new branch in existing code:

- `zoneSize(zone, min, max)`
- `copyLimit(max)`
- `restrictionList(listId)`
- `pointCap(listId, cap)`
- `cardPool(predicate)`

### Check against Magic

| Magic needs | Covered by |
|---|---|
| Foil and nonfoil under one collector number | `variant` |
| Many printings of one card | `card` and `printing` |
| Two-faced and split cards | `attributes` |
| Per-format legality | `cardPool`, `restrictionList` |
| Four copies, but unlimited basic lands | Magic's own copy rule |
| Commander zone, single copies, colour identity | a zone and Magic-specific rules |

### Keeping it honest

- A shared test suite that every game module must pass.
- A tiny made-up game, used only in tests, that the core must run without changes.
- A lint rule that stops core code importing from any game folder.

## Yu-Gi-Oh formats

| Format | Type | Data source |
|---|---|---|
| TCG, OCG, GOAT | copy limits | YGOPRODeck API |
| Traditional, World, Speed Duel | copy limits | ProjectIgnis LFLists on GitHub (no licence stated) |
| Genesys | points, no Link or Pendulum monsters | official Konami page; import method to be worked out |
| Edison | March 2010 list plus card pool | pool in YGOPRODeck API; list needs a one-time import |
| Master Duel | copy limits plus card pool | pool in YGOPRODeck API; **no list source found yet** |
| House lists | copy limits or points | made in the app, or an uploaded `.lflist.conf` file |

- Genesys caps vary by event and default to 100 points, so the cap is a deck setting.
- Lists are stored by date, so a deck can be checked against an older list.

## Card data

- YGOPRODeck: 14,752 cards, 44,992 printings, about 25 MB in one request. Check its version daily and download only when it changes.
- Images are downloaded once, when first viewed, at a limited rate, and served from our server. Their rules forbid repeated hotlinking.
- Known problems in the data: some rarities are just "2" or "3", 9 set codes point to more than one card, set names contain HTML codes, and many prices are 0. Import must clean or flag these and never drop them silently.

## Adding cards

- Search by name, then pick a printing.
- Quick entry: type a set code and press Enter. About 90% of codes have one rarity and need no further choice.
- Batch defaults for location and condition.
- CSV import and export.

All of these produce candidate printings that go to one review queue. The future scanner is one more producer.

Note for the future model: artwork identifies the *card*, but not which *printing* it is, since reprints often share art. The scanner will also need the set code, or a tap to choose.

## Stack

- Next.js and TypeScript, installable on phones
- Postgres with Drizzle
- Docker Compose: app, database, and Caddy for HTTPS
- Nightly database backup copied off the server

```
src/core/         game-neutral logic: collection, friends, loans, decks
src/games/ygo/    the Yu-Gi-Oh module
src/games/index   the registry
src/db/           schema and migrations
src/app/          pages and API
```

## Build order

1. Project setup, accounts, friend codes, visibility checks
2. Game module interface, YGO catalogue import, image cache
3. Collection, locations, quick entry, CSV
4. Loans
5. **Stop and agree the deckbuilder**
6. Decks, formats, banlists, availability
7. Deployment to the cloud server

Later: scanner, Magic, shopping lists, wishlists and trades, collection value.
