# Card collection manager: design

Status, 2026-12-23: steps 1 to 4 of the build order are done. The deckbuilder is next and still to be agreed.

## Scope

About 5 users, Yu-Gi-Oh first, Magic next. Runs on a small cloud server.

**In the first version:** accounts, friend codes, card catalogue, collection, locations, loans, decks with availability, several YGO formats and banlists.

**Not now:**
- Scanner. The owner plans to train an image model later. See "Adding cards".
- Any Magic code. The design only has to leave room for it.
- Non-English cards.
- Master Duel.
- CSV import. Nobody has an existing list.

**Still open:** the deckbuilder's features and screens. Only its data model is settled here.

## Main ideas

1. **One record per physical card.** Lending, moving or reserving one copy never means splitting a quantity. The UI groups identical copies ("Ash Blossom x3").
2. **Owner, holder and location are separate.** A lent card keeps its owner, its holder is the borrower, and its location is one of the holder's locations.
3. **The core never mentions a specific game.** Everything game-specific lives in a game module.

## Data model

| Table | Key fields |
|---|---|
| `user` | name, email, friend code. Sessions and Google accounts sit beside it |
| `friendship` | requester, addressee, accepted at |
| `card` | game, external id, name, copy key, `attributes` (JSON, checked by the game module) |
| `printing` | card, TCGplayer product number, set code, variant, label, prices by finish |
| `location` | user, parent location, name, hidden |
| `copy` | printing, finish, condition, owner, holder, location, hidden |
| `loan` | copy, borrower, status, due date, where it goes back to |
| `deck` (planned) | user, game, format, name, status (idea, built), shared |
| `deck_entry` (planned) | deck, zone, card, quantity |
| `deck_copy` (planned) | deck, copy. A copy can be in at most one built deck |
| `restriction_list` (planned) | game, name, effective date, source |
| `restriction_entry` (planned) | list, card, max copies or points |

Notes:
- `variant` is the rarity. `finish` is the edition in Yu-Gi-Oh and foil or normal in Magic. TCGplayer uses the same split for every game.
- A loan covers one physical card, so part of a pile can come back first.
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
- Sign-in is with Google only. Keeping the Google project in Testing mode limits it to listed addresses. Anyone who does get in still sees nothing without an accepted friend request.

## Loans

`requested -> approved -> handed over -> returned`, or `declined` / `cancelled`.

- Approval reserves the copies. Handover changes the holder. Return changes it back.
- The borrower chooses where the card is kept. The owner sees who has it.

- Your cards, borrowed cards and history are separate lists with their own pages.
- The server and database work in UTC. A due date is a plain calendar day, and the browser decides in local time whether it has passed.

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

The module covers what is built today; see `src/games/types.ts`. The deckbuilder will add zones, formats, search filters and deck file formats, along these lines:

```ts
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
| Foil and nonfoil under one collector number | `finish` |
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
| Genesys | points, no Link or Pendulum monsters | YGOPRODeck API, which returns points when asked for the Genesys format |
| Edison | March 2010 list plus card pool | pool in YGOPRODeck API; list needs a one-time import |
| House lists | copy limits or points | made in the app, or an uploaded `.lflist.conf` file |

- Genesys caps vary by event and default to 100 points, so the cap is a deck setting.
- Lists are stored by date, so a deck can be checked against an older list.

## Card data

- Card details come from YGOPRODeck: 14,752 cards in one 25 MB request.
- Printings, codes and prices come from TCGplayer, through its public daily copy TCGCSV: 46,728 printings matched.
- 285 numbered products (0.6%) match no card and are listed in `unmatched.txt` on each import. Most are tokens, German editions and Speed Duel skill cards.
- 550 cards have no TCGplayer printing, so they can be viewed but not added.
- Images are downloaded once, when first viewed, at a limited rate, and served from our server. Their rules forbid repeated hotlinking.

## Adding cards

- One search box takes a name, a set code or a TCGplayer number. Enter picks the first result.
- Location and condition stay set between cards.
- Everything just added is listed with an undo.
- A YDK file or YDKE link adds a whole deck. Those formats hold passcodes only, so each card starts on its cheapest printing and can be changed before adding.

The future scanner only has to produce the same search results to fit in.

`CardSearch` and `CardViewer` in `src/components/` are shared: the screen using them decides what picking a card does and which actions the viewer shows. The deckbuilder should use both.

Note for the future model: artwork identifies the *card*, but not which *printing* it is, since reprints often share art. The scanner will also need the set code, or a tap to choose.

## Collection table

- One row per card, printing, edition, condition, owner and place, with a quantity.
- Sorting, filtering and paging happen in the database, and the filters live in the page address, so a view can be bookmarked.
- The selected rows, or everything the filters match, can be saved as YDK or copied as YDKE.
- `free` is how many copies can really move: not lent, promised, or already asked for.

Deck list formats belong to the game module (`listFormats`, `zoneOf`), so Magic can bring its own. The deckbuilder should use the same ones.

## Stack

- Next.js and TypeScript, installable on phones
- Postgres with Drizzle
- Better Auth for Google sign-in
- Docker Compose for the server: app, database, and Caddy for HTTPS (not built yet)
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
3. Collection, locations, quick entry
4. Loans
5. **Stop and agree the deckbuilder**
6. Decks, formats, banlists, availability
7. Deployment to the cloud server

Later: scanner, Magic, CSV, shopping lists, wishlists and trades, collection value.
