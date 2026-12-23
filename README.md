# Card collection

Track trading cards with friends: who owns each card, where it is, and who can lend it. Build decks and cubes, and draft a cube live with friends. Yu-Gi-Oh! first, built so other games can be added. The plan is in [docs/design.md](docs/design.md).

## Run it

You need Node 24. You don't need Docker.

```sh
npm install
cp .env.example .env.local    # then set BETTER_AUTH_SECRET
npm run db                    # keep this running in its own terminal
npm run migrate
npm run import                # first run takes about 15 minutes
npm run dev                   # http://localhost:3000
```

While developing, the sign-in page also offers test users, so you can try sharing and lending without Google. Production builds never include that.

After pulling changes, run `npm run migrate` and `npm run import` again.

To put it online for your friends, follow [docs/deploy.md](docs/deploy.md). The copy on your computer keeps its own database.

## Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project. Open **Google Auth Platform**, choose **Get started**, and pick **External** as the audience.
2. The app only asks for name and email address. For such apps [Google doesn't limit sign-in to your test users](https://support.google.com/cloud/answer/15549945), so anyone with a Google account who finds the site can make an account. They see nothing of yours until you accept them as a friend.
3. Under **Clients**, create a client of type **Web application**, with this redirect URI:
   `http://localhost:3000/api/auth/callback/google`
   [docs/deploy.md](docs/deploy.md) says what to add once the app is online.
4. Copy the client secret right away, because Google shows it only once. Put the client ID and secret in `.env.local` and restart.

## Commands

| Command | What it does |
|---|---|
| `npm test` | Tests, against a throwaway Postgres |
| `npm run typecheck` / `npm run lint` | Code checks |
| `npm run update` | Update everything: new cards, printings, prices, banlists and points, and recent tournament decks. Does your own database first and then the online one, if `.env.hosted` exists. Sources are asked at most once every 20 hours |
| `npm run import` / `npm run import:hosted` | The same for only your own or only the online database |
| `npx drizzle-kit generate` | Create a migration after changing `src/db/schema.ts` |

## Adding a game

1. Add a folder in `src/games/` that exports a `GameModule` (see `src/games/types.ts`). Its icons go in `public/icons/<game>/`.
2. List it in `src/games/index.ts`.

Nothing else should need to change; a lint rule stops other code from importing a specific game. `src/games/tcgplayer.ts` already loads printings and prices for any game TCGplayer sells.

## Data sources

Card details, images, current banlists and Genesys points: [YGOPRODeck](https://ygoprodeck.com/api-guide/). The GOAT list and old card texts: [ProjectIgnis](https://github.com/ProjectIgnis). The Edison list: [Yugipedia](https://yugipedia.com/wiki/March_2010_Lists_(TCG)) and [edisonformat.com](https://www.edisonformat.com/functional-errata.html). Which cards are played together: tournament decks from [YGOPRODeck](https://ygoprodeck.com/deck-search/). Printings, codes and prices: TCGplayer, through [TCGCSV](https://tcgcsv.com/). Images are saved to `.data/images` the first time they are viewed. Icon credits are in [public/icons/ygo/CREDITS.md](public/icons/ygo/CREDITS.md).
