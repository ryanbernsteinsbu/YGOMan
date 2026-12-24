# Card collection manager: design

Status, 2026-12-23: steps 1 to 7 of the build order are done. Next is deployment.

## Scope

About 5 users, Yu-Gi-Oh first, Magic next. Runs on a small cloud server.

**In the first version:** accounts, friend codes, card catalogue, collection, locations, loans, and a deckbuilder with several YGO formats.

**Not now:**
- Scanner. The owner plans to train an image model later. See "Adding cards".
- Any Magic code. The design only has to leave room for it.
- Non-English cards.
- Master Duel.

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
| `deck` | user, kind (deck, cube or drafted), game, name, notes, shared, version, and one JSON document with the format, point cap, cards in order and flags |
| `draft` | token, host, cube, status, settings, frozen cube, players, invited users, and the state of play |
| `duel` | token, host, game, status, both players with their own copy of a deck, invited users, and the state of play |
| `shared_deck` | token, user, kind, game, name, and a frozen copy of the deck document |

Notes:
- `variant` is the rarity. `finish` is the edition in Yu-Gi-Oh and foil or normal in Magic. TCGplayer uses the same split for every game.
- A loan covers one physical card, so part of a pile can come back first.
- `copy key` identifies cards that share a copy limit. In Yu-Gi-Oh, "Harpie Lady 1" counts as "Harpie Lady".
- Decks hold cards, not printings, so any printing you own satisfies them.
- `card.formats` says how each format treats a card: copies allowed, points, and a note. A format that is missing doesn't allow the card.
- A card whose text changed can have several rows with one `family`: today's version, plus the old ones some format still plays. The collection only uses today's.

## Friends and privacy

- Each user has a random friend code such as `K7QF-2MXR`, without easily confused characters. It can be regenerated, which stops the old one working.
- Entering a code sends a **request**; the other person must accept. A leaked code alone exposes nothing.
- Code lookups are rate limited.
- Friendships are pairwise. Friends of friends see nothing.
- Friends can see your cards. Only you can edit them or approve loans.
- Cards and whole locations can be hidden.
- Decks are private unless shared. Friends can then look, but not edit.
- A share link works for anyone, even without an account. It shows a frozen copy of the cards and flags, never the notes or the owner's name. Visitors without an account can only load pictures of cards in shared decks.
- Removing a friend hides both collections, but open loans stay visible to both people until closed.
- Every read of another user's data goes through one server-side visibility check, with tests for strangers, pending requests, friends, former friends and hidden cards.
- A draft link works for anyone too. Guests type a name and get a cookie; the app only ever shows a hash of it. They reach that draft and its card pictures, and nothing else.
- Nobody is ever sent another player's picks, not even after the draft.
- Sign-in is with Google only. Anyone with a Google account can make an account: Google's test-user list doesn't limit apps that only ask for name and email address. They see nothing without an accepted friend request.

## Loans

`requested -> approved -> handed over -> returned`, or `declined` / `cancelled`.

- Approval reserves the copies. Handover changes the holder. Return changes it back.
- The borrower chooses where the card is kept. The owner sees who has it.

- Your cards, borrowed cards and history are separate lists with their own pages.
- The server and database work in UTC. A due date is a plain calendar day, and the browser decides in local time whether it has passed.

## Deckbuilder

- Decks are plans. Building one never reads the collection. The Realize tab does that.
- Breakdown shows each flag's share of the main deck and the average number in an opening hand (share times hand size).
- Adding a card is refused if it is forbidden, not in the format, at its copy limit across all zones, or its zone is full. Points only warn.
- A deck can still break rules after an import, a format change or a new banlist. Every card stays, is marked in red, and can be moved or removed.
- Changing format swaps each card for the version that format plays.
- Every change saves the whole deck after half a second. The version number stops two open tabs from overwriting each other.
- Share makes a full copy with its own link. Editing or deleting the original doesn't change it, and anyone signed in can save it as their own deck. There is no way to withdraw a link yet.
- In the search, picking a monster kind drops the ones no real card has with it. The combinations are read from the catalogue.
- Deck pages use the whole window, so cards grow with it, up to 10 in a row. Dragging either side of the zones makes them narrower and keeps them in the middle of their space (`deck-window.tsx`), so more cards fit on the screen. Loading the page again starts at the full width. Below 1024 px the card search becomes a bottom sheet.
- The total cost adds the cheapest printing of every card in all zones.
- Suggest flags guesses from the card text with patterns in `src/games/ygo/flags.ts`, at most 3 per card. It only fills cards without flags. An AI model would judge better, but would cost money and need re-running for new cards.
- Undo keeps whole decks in memory until the page closes. It covers cards, order, flags, format and imports, not the name or notes.
- Leaving an illegal or unsaved deck asks first. Browsers don't let a page stop their own Back button.
- `src/core/deck-rules.ts` holds the rules. It runs in the browser and knows no game.
- A dragged card held near the top or bottom of the screen scrolls the page (`carryCard`).
- The mouse adds, removes and drags. Touch and keyboard do the same through the card's details window.

## Cubes and drafts

- A cube is a deck of kind `cube`. It uses the same builder, saving and sharing. `settingsFor` in `deck-rules.ts` turns off the banlist, copy limits and points, and turns the side deck into cards every player gets for free.
- A cube's format only chooses which cards can be searched and which version of their text is used.
- A draft follows its cube until it starts, and then keeps its own copy.
- `src/core/draft-rules.ts` holds the draft itself as pure functions: deal, pick, time out, pause. It knows no game: the first zone is drafted in main packs, and other zones in extra packs.
- The whole state is one database row, locked for each change, so nothing is lost if the server restarts.
- Each browser asks again and again if its view changed (`pollDraft`): every second while it waits for others, every three seconds while its player still has to pick, and not at all while its tab is hidden. The row's `version` makes "no" a cheap answer.
- Every pack in hand has a turn number, so a repeated click or a pick that crosses with the timer can't take a card from the next pack.
- A pack with no choice left is taken automatically.
- Who is online (`seen`) and when the next timer runs out (`due`) are in the row too. Whoever asks first after a timer has run out makes the overdue picks. So nothing depends on one long-running server, and it works on Vercel.
- Bots are for testing and always take the first card.
- A drafted deck is a deck of kind `drafted`: no banlist, and the side deck becomes "Not used".
- The charts count traits, which each game names in its `deck` settings (`traits`). Yu-Gi-Oh has archetypes, monster types (Dragon, Fiend) and attributes. One bar per trait is cut into slices as wide as their share. The 8 biggest values have a colour and keep it while they stay among the 8.
- Pegasus mode is a draft setting, off by default. After every few picks (5 by default) everyone waits for each other, and then the same random event hits all decks at once. People choose an opponent, a card in their own deck, or a card from a few shown, in 30 seconds unless the host sets another time; after that the choice is random. Then everyone sees pictures of what they won and lost.
- `src/core/draft-events.ts` runs the events and knows no game. The 40 events are a list in `src/games/ygo/pegasus.ts` (`draftEvents` in the game module), so another game can have its own or none. No event comes back before all others that work at that moment were used.
- In one event, every opponent can be chosen only once, so nobody is hit by everyone. Events only use cards from the cube: first those in no pack, then copies. If events leave a deck below the smallest main deck, it is filled up at the end with random cards, at most as many as events took.
- Other ways to draft, such as Winston or Grid, are not built. They would need their own rules file and table.

## Duels

- Its own tab. Alone, against nobody or against a second deck you also play, or against a friend by invitation or link. Without an account, the link leads to signing up first.
- Played by hand or automatically; whoever starts the duel chooses, and automatic is the default. By hand is like Dueling Book: the app moves cards, keeps secrets and writes a log. It checks no rules. "Automatic duels" below has the other way.
- `src/core/duel-rules.ts` is the table as pure functions and knows no game. The zones, phases, life points and ways to play a card are data (`duel` in the game module; `src/games/ygo/duel.ts`), so another game brings its own board.
- It lives in one locked row and browsers ask for changes, like drafts. They ask every second while things happen, slow down to every five seconds when nothing changes, ask only every five seconds while the duel waits for their own player, and not at all in a hidden tab (`use-duel.ts`). "Nothing new" is one query. Whoever does something gets the new table back at once, from the row that was just saved.
- Each player is only sent what they may know (`duelView`). Hands, decks, face-down cards and the extra deck of the other player leave the server as a number or a card back. Your own deck is only sent while you look through it, and the other player sees that in the log.
- Every card has a number that changes when its pile is shuffled, so nobody can follow a card through a shuffle.
- A card always goes to its owner's hand, deck or graveyard, and materials go to the graveyard when their monster leaves. That is all it does by itself. Whoever plays a card always chooses its zone.
- "Start turn" appears once the other player has ended theirs, and draws a card. The first turn starts by itself. In formats with older rules (`classic` in the board: Edison and GOAT) the player who goes first draws too, and there are no Extra Monster Zones. That holds when both decks are in such a format.
- Declared effects, attacks, shuffles, draws, Thinking and OK are lines in the log with an `effect`. Browsers play the animation and sound once when the line arrives, so nothing has to be switched off again.
- Sounds are made in the browser (`use-sounds.ts`), except the one for drawing (`public/sounds/draw.mp3`). A button turns them off.
- A duel has one format, or no banlist. In a format, both decks must follow its banlist and copy limits, and in Genesys stay within 100 points whatever cap the deck was given. Checked on the server when a deck is chosen (`readDeck` in `src/core/duels.ts`), and the deck gets that format's version of each card. The size of a deck isn't checked, so unfinished decks can be tested.
- "Related cards" in the card viewer lists the card's archetypes, and then cards from outside them that tournament decks play with it (`relatedCards`, `src/core/played-with.ts`). Those come from the 8,000 newest tournament decks on YGOPRODeck. Their deck list isn't part of the documented API, so the import goes on without it if it changes.
- A duel keeps its own copy of each deck. Before each game you can swap side deck cards one for one, so no part of the deck changes size. Dice decide who chooses who starts the first game (the server rolls, and browsers show it), and after that the loser chooses.
- Every game is recorded: the table at the start, then one row per move with what it changed (`replay` and `replay_step`, `src/core/replay-rules.ts`). Old replays keep working when the rules code changes, because nothing is played again.
- A replay opens once the game is over or was left, so nobody can use it to look into a hand. It shows both hands and face-down cards, but not what is left in the decks and extra decks.
- Anyone with the link can watch a replay, without an account. They may load the pictures of cards in finished games (`replay.cards`) and no others. The History tab lists your own. Finished games are deleted after 7 days unless one of their players saved them. Old ones are cleared out whenever a game ends.
- "Copy watch link" gives a second link, with its own token, that lets anyone watch live without an account (`/watch`). It can't be used to join. Whoever opens it, even a player, gets what someone without a seat may see: no hands, no face-down cards, no deck names and no replay link. Cards a player shows and the chat are open. People with an account see the same through the duel's own link once both seats are taken.
- Pictures follow the same rule: without an account only those of open cards load (`duel.open`, updated with every move), so nobody can find out what is in a hand by asking for pictures.
- Not built: timers, undo, playing without an account, and Speed or Rush Duel boards.

### Automatic duels

- The game knows the rules and card effects, and only offers what is allowed. The engine is EDOPro's (`ocgcore-wasm`), and the card scripts, values and texts are Project Ignis's. Their rulings are the standard: where a script differs from an official ruling, the duel follows the script.
- **A duel is a seed plus the answers so far** (`duel.ruled`). The engine keeps nothing else, so any server can pick up a duel by playing it again (`withEngine` in `src/games/ygo/engine.ts`). The last few running duels stay in memory, so that is rarely needed.
- For that to work, the same answers must always lead to the same duel. Two things would break it: the clock, which stands still while the engine starts, and reading the table, which runs card scripts. So the table is read exactly once after every answer, also when a duel is played again (`Engine.look`). Playing a long duel again from the start takes about 0.1 seconds.
- Project Ignis's scripts are used as they are, plus our own `additions.ts`. It corrects mistakes in single scripts (`FIXES`), and adds two things after they are loaded: Synchro Materials that already failed aren't tried again in another order (that took half a minute with nine monsters), and cards that copy each other's effect don't ask each other forever.
- If the engine still crashes, the move is refused and the duel stays as it was.
- `src/games/ygo/referee.ts` turns what the engine says into the same table, log and effects the manual duel has, and its questions into an `Ask`. The core knows no game: it only passes answers to the module's `referee`. In tests, the table is compared with the engine's after every step.
- One question at a time (`table.ask`). Only the player who is asked gets it, and it names no card that player can't see. Everyone else only learns who is being waited for. An answer carries the question's number, so a double click or an old page can't answer the next one.
- What lies on the table is chosen on the table: cards with a bright edge, and zones. Everything else opens a window (`asking.tsx`).
- Windows open in the middle of the screen and can be dragged anywhere on it (`floating.tsx`). The next one of its kind opens where the last one was left. Only automatic duels have these; the manual table keeps its fixed windows.
- Prompts are as small as possible and let the table show through. What they respond to isn't repeated, because the chain and the log say it. A question about effects shows the cards that can be used: one is chosen, there or on the table, and Confirm activates it. If there is only one, it is chosen already.
- The effect itself is highlighted in the card's text beside the table (`effect-text.ts`). The engine only knows a short name for it, so the sentence is found by the words they share, the place of the card and the order of its effects. Checked against the order in the scripts, that fits about 96% of modern effects. If it isn't clear, nothing is highlighted and the prompt shows the short name. Small screens have no room beside the table, so there the prompt shows the sentence.
- Shown cards flash over the table and are written in the log. Nothing has to be closed.
- The chain is shown to everyone while it lasts: as a list with what each effect targets, and as numbers on the zones it was activated from.
- Choices that have to add up, such as Levels for a Ritual Summon, show the total so far. Confirm only works when it is right (`addsUp`, which the server uses too).
- With a mouse, pointing at a card shows its text. A finger can't point, so in a window the first tap shows a card and a button chooses it.
- Escape does what the "no" button does. A sound calls a player back when the duel starts waiting for them.
- "Ask me to respond" has three settings. "When it matters" skips the moments where nothing just happened, "Always" asks whenever something could be activated, and "Only for my own triggers" skips every response to the other player. When something has to be activated, the question always comes. "Not again this turn" in the window does the same as "Only for my own triggers" until the turn ends (`quiet`).
- Modern duels follow today's rules. Edison and GOAT follow Master Rule 1, with the old card versions the app has for those formats. Cards that worked differently but have no old version follow today's text, and their player reads that in the log when the game starts.
- `npm run import` and `npm run update` fetch the scripts and store them in `rule_file`. Only changed files are saved, under a new release number, and a running duel keeps the release it began with. A card without a script can't be used in an automatic duel yet, and the message names it.
- Not built: a computer opponent.
- The engine and the scripts are AGPL-3.0, so everyone who uses the site must be able to get the app's source. The link is on the duel page.

## What a request costs

The free plans count requests, computing time and hours the database is awake, so:

- Links don't load pages ahead (`components/link.tsx`). Every page is made for one person, so that would be up to 27 extra requests per page.
- A server remembers who a session cookie belongs to for a minute (`currentUser`).
- The lists of sets and tags for the deckbuilder's filters are kept for an hour (`hourly` in `deck-search.ts`).
- Pages that look for news by themselves stop after ten minutes without anyone using them (`attended.ts`).

## Realize

- Its own tab, for decks and cubes. It counts what you have, what friends can lend and what is missing (`src/core/availability.ts`).
- It works by card, so any printing counts. What a drafted deck doesn't use is left out.

## Game modules (open/closed)

Adding a game means adding one folder and one line in the registry. Core code, core tables and existing games do not change.

See `GameModule` in `src/games/types.ts`. Everything the deckbuilder shows comes from the module's `deck` settings, and everything the duel table shows from its `duel` board. Both are plain data. The deck settings are: formats, zones and their sizes, card groups and colours, search filters and when they appear, flags, and hand size. `describe` also names the icons for a card; the pictures live in `public/icons/<game>/`. What a format allows is stored on each card at import, so a new format is new data and not new code.

### Check against Magic

| Magic needs | Covered by |
|---|---|
| Foil and nonfoil under one collector number | `finish` |
| Many printings of one card | `card` and `printing` |
| Two-faced and split cards | `attributes` |
| Per-format legality | `card.formats` |
| Four copies, but unlimited basic lands | a high limit on basic lands in `card.formats` |
| Commander zone, single copies | a zone, and limits of 1 |
| Zone sizes that differ by format, colour identity | **not covered yet**: zone sizes would move into the format, and colour identity needs a rule hook |

### Keeping it honest

- A shared test suite that every game module must pass.
- A tiny made-up game, used only in tests, that the core must run without changes.
- A lint rule that stops core code importing from any game folder.

## Yu-Gi-Oh formats

| Format | What it is | Data source |
|---|---|---|
| TCG, OCG | today's banlists | YGOPRODeck API, with gaps filled as described below |
| Genesys | points, 3 copies, no Link or Pendulum monsters | YGOPRODeck API |
| Edison | March 2010 list and card pool | pool from YGOPRODeck; list from Yugipedia, kept in `edison.ts` because it never changes |
| GOAT | April 2005 list and card pool | ProjectIgnis LFLists |

- The latest list applies to every deck after the next import.
- YGOPRODeck leaves some things out. A card with a normal English printing in a released set counts as TCG, whatever it says. Where it gives no limit, ProjectIgnis LFLists does.
- The Genesys cap starts at 100 points and is a deck setting, because events differ.
- Old card texts come from EDOPro's databases (ProjectIgnis BabelCDB). GOAT's list names the exact versions it plays.
- edisonformat.com lists 36 cards that worked differently in Edison. 13 have an old text to show. The other 23 show today's text with a note.
- Old versions export under EDOPro's own passcodes, which other programs may not know.

## Card data

- Card details come from YGOPRODeck: 14,752 cards in one 25 MB request.
- Printings, codes and prices come from TCGplayer, through its public daily copy TCGCSV: 46,728 printings matched.
- 279 numbered products (0.6%) match no card and are listed in `unmatched.txt` on each import. Most are German editions, tokens and Speed Duel skill cards.
- 550 cards have no TCGplayer printing, so they can be viewed but not added.
- Archetypes: a card belongs to every archetype in its name, plus those its text says it is treated as, plus YGOPRODeck's own label (`archetypes.ts`). Checked against EDOPro's list, 98% of what this finds is right. It misses some where only part of a word matches, such as "Evilswarm" for "lswarm".
- Images are downloaded once, when first viewed, at a limited rate, and served from our server. Their rules forbid repeated hotlinking.

## Adding cards

- One search box takes a name, a set code or a TCGplayer number. Enter picks the first result.
- Location and condition stay set between cards.
- Everything just added is listed with an undo.
- A YDK file, YDKE link or CSV (`passcode,"name",type,copies`) adds a whole list. None of them names a printing, so each card starts on its cheapest printing and can be changed before adding.

The future scanner only has to produce the same search results to fit in.

`CardSearch` and `CardViewer` in `src/components/` are shared: the screen using them decides what picking a card does and which actions the viewer shows.

Note for the future model: artwork identifies the *card*, but not which *printing* it is, since reprints often share art. The scanner will also need the set code, or a tap to choose.

## Collection table

- One row per card, printing, edition, condition, owner and place, with a quantity.
- Sorting, filtering and paging happen in the database, and the filters live in the page address, so a view can be bookmarked.
- The selected rows, or everything the filters match, can be saved as YDK or copied as YDKE.
- `free` is how many copies can really move: not lent, promised, or already asked for.

Deck list formats belong to the game module (`listFormats`, `zoneOf`), so Magic can bring its own. The deckbuilder uses the same ones.

## Stack

- Next.js and TypeScript, installable on phones
- Postgres with Drizzle
- Better Auth for Google sign-in
- Vercel for the app and Neon for the database; see [deploy.md](deploy.md). Developing still uses the local Postgres from `npm run db`
- Card pictures: a folder on disk locally. On Vercel its CDN keeps them, because its disk is read-only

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
5. Deckbuilder, formats and banlists
6. Cubes and live drafts
7. Duels
8. Deployment to the cloud server

Later: scanner, Magic, shopping lists, wishlists and trades, collection value.
