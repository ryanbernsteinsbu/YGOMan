# Put it online with Vercel and Neon

Vercel runs the app and Neon holds the database. Both have a free plan that fits about five friends. Your local copy isn't touched: it keeps using its own database on your computer, so you can test there first.

You need about 30 minutes, a [Vercel](https://vercel.com/signup) account (choose the free **Hobby** plan) and a Google account.

## 1. Create the project on Vercel

In the project folder:

```sh
npx vercel login
npx vercel link       # answer yes to create a new project, and keep the settings it suggests
```

Nothing is online yet. If you already have a `.env.local`, copy it somewhere first, because this command can write online settings into it.

## 2. Add the Neon database

1. Open [Neon on the Vercel Marketplace](https://vercel.com/marketplace/neon), click **Install**, and choose **Create New Neon Account**.
2. Region: **Washington, D.C.** (`iad1`, US East), because that's where Vercel runs new projects. If you all live elsewhere, choose a region near you, and set the same one in Vercel under **Settings → Functions → Function Regions**.
3. Turn **Auth** off. The app has its own sign-in. Choose the **Free** plan and create it.
4. At **Connect a Project**, choose your project and tick only **Production**. That stops test versions from changing your real data.

This gives the app `DATABASE_URL` and `DATABASE_URL_UNPOOLED` by itself.

## 3. Add the sign-in settings

Your address is on the project's page in Vercel under **Domains**, for example `https://my-cards.vercel.app`. If none shows yet, it's usually the project name followed by `.vercel.app`; check it after step 4.

1. In [Google Cloud Console](https://console.cloud.google.com/), follow "Google sign-in" in the [README](../README.md) if you haven't yet. Then add a second redirect URI to the same client, with your own address:
   `https://my-cards.vercel.app/api/auth/callback/google`
   Google can take from five minutes to a few hours to accept a new one.
2. In Vercel, open **Settings → Environment Variables** and add these for **Production**:

| Name | Value |
|---|---|
| `BETTER_AUTH_URL` | Your address, without a slash at the end |
| `BETTER_AUTH_SECRET` | A new random text: run `openssl rand -hex 32`. Don't reuse the local one |
| `GOOGLE_CLIENT_ID` | From Google |
| `GOOGLE_CLIENT_SECRET` | From Google, which shows it only once |

The site only picks up new or changed values the next time you put it online.

## 4. Put it online

```sh
npx vercel --prod
```

This also creates the tables in Neon, and updates them every time you do it again.

If the address differs from what you guessed in step 3, correct it in both places and run the command again.

## 5. Fill in the cards

The import takes too long for Vercel, so your computer does it and writes straight to Neon.

1. In Vercel, open **Storage → your database → Open in Neon**. Click **Connect**, turn **Connection pooling** off, and copy the connection string.
2. Make a file `.env.hosted` in the project folder with one line. Git ignores this file; don't share it.

   ```
   DATABASE_URL="postgresql://…"
   ```
3. Run:

   ```sh
   npm run import:hosted
   ```

When you want new cards, prices, banlists and tournament decks, run `npm run update`. It updates your own database and the online one.

## 6. Check it

1. Open your address and sign in with Google.
2. Search for a card. The first picture of each card takes a moment.
3. Open a draft link in a private window and join as a guest. Both windows should see each other within a few seconds.
4. Test a deck alone under **Duel**, restart it after a turn, and open its replay under **History**. The replay link should also work in a private window.
5. Open a duel, click **Copy watch link**, and open that link in a private window. You should see card backs instead of hands.

## Later: putting changes online

Push to `main` on GitHub. [The pipeline](../.github/workflows/ci.yml) runs the checks and tests, and only if they pass it updates the online tables and the site. Pull requests are checked but don't go online. Set it up once:

1. Create a repository on GitHub, without a README. It can be private until automatic duels go online; see below.
2. In Vercel, open [Account Settings → Tokens](https://vercel.com/account/settings/tokens) and create a token. As its scope, choose the team your project is in, not your full account. It stops working on the date you choose; then make a new one and replace it in step 3.
3. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**. Name it `VERCEL_TOKEN` and paste the token.
4. If this isn't the original project, put the two ids from your `.vercel/project.json` in the pipeline file.
5. Push. The **Actions** tab shows how it goes.

Don't also connect the repository in Vercel under **Settings → Git**. Vercel would then put every push online by itself, without waiting for the tests.

`npx vercel --prod` still puts your local copy online without GitHub. New cards and banlists don't need a push; run `npm run update`.

### Automatic duels

They need two things before they work online:

1. Run `npm run import:hosted` once after the push, so the rules and card scripts are in the online database (about 40 MB). `npm run update` keeps them up to date.
2. The engine and the scripts have a licence (AGPL-3.0) that gives everyone who uses the site a right to the app's source. The duel page links to the GitHub repository, so make it public under **Settings → General → Danger Zone → Change visibility**. Check first that no secret was ever committed.

If an update breaks something, choose an older version under **Deployments** in Vercel and pick **Instant Rollback**. This brings back the old app but not old data.

## Good to know

- **Limits.** The free plans allow about 1,000,000 requests a month (Vercel) and 1 GB of data (Neon); the cards take about 0.1 GB. Vercel also counts computing time (4 hours) and Neon counts the hours the database is awake (400 at its smallest size, fewer when it grows). A duel uses about 3,000 requests an hour with two players, and at most 3,600 more for everyone who watches. An 8-player draft uses up to 20,000. Hidden pages ask for nothing, and pages nobody has used for a while stop asking, so the database can sleep. To make the hours last, set the largest size of the database's compute in Neon to 0.25 CU.
- **Slow first page.** Neon sleeps after 5 quiet minutes. The next visit then takes a little longer.
- **Backups.** The free plan can only go back 6 hours. For your own copy, run this now and then with the same connection string: `pg_dump "postgresql://…" > backup.sql`. `pg_dump` must not be older than the database, which is Postgres 18; `pg_dump --version` shows yours.
- **Starts empty.** Decks and cubes from your computer don't move along. Download them as YDK and import them online.
- **Personal use only.** Vercel's free plan doesn't allow commercial use.
- **Who can sign in.** Anyone with a Google account who finds the address can make an account, but they see nothing of yours until you accept them as a friend. Google's test-user list doesn't stop them, because the app only asks for name and email address. Guests in drafts and people with a watch or replay link don't need an account.

## If something goes wrong

| What you see | What to do |
|---|---|
| Google says `redirect_uri_mismatch` | The address in Google must match exactly, including `https://` and `/api/auth/callback/google`. If it does, wait a while: changes can take a few hours |
| "Google sign-in isn't set up yet" | Add both Google values for **Production** (step 3), then put the site online again |
| The **deploy** step on GitHub fails | Check that `VERCEL_TOKEN` is there, belongs to the right team and hasn't expired |
| Vercel shows a deployment as **Blocked**: the commit author has no permission | On the free plan, commits in a private repository must be [by the owner of the Vercel account](https://vercel.com/docs/deployments/troubleshoot-project-collaboration). In Vercel, open **Settings → Authentication** and connect the GitHub account you commit with, then run the job again |
| Sign-in goes to the wrong address | Correct `BETTER_AUTH_URL`, then put the site online again |
| No cards in the search | Do step 5 |
| The build fails at "migrate" | Check that Neon is connected to **Production** (step 2.4) |
| Anything else | Open **Logs** in Vercel; it keeps the last hour |
