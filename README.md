# Credit Book

Credit tracking for a distributor: shops, bills, cash and cheque payments, credit notes, cheques through the bank, reports, an audit log and an opening-balance import. React, TypeScript and Vite in the browser; Supabase (PostgreSQL and sign-in) behind it.

## Quick start

You need Node.js 22.12 or newer in the Node 22 line (`nvm use` reads `.nvmrc`) and Docker, running.

```sh
nvm use
npm run setup
npm run dev
```

`npm run setup` installs the packages, starts the local database, applies the migrations, asks for a name, email and password for your owner account and writes `.env.local`. Then `npm run dev` opens the app at http://localhost:5173, already signed in. The tables start empty: add your own companies, shops and bills, or import opening balances in Settings.

Running `npm run setup` again is safe: it applies only new migrations, never wipes data, and leaves an existing `.env.local` and account alone.

`.env.local` keeps your local password in plain text, so `npm run dev` can sign in by itself. Use a password you use nowhere else, and never your password for the live site (see [Security checklist](#security-checklist)).

## How the code is organised

A screen asks a question or saves a change; the answer comes from a function in the database, which holds the business rules.

| Folder | What is in it |
|---|---|
| `src/pages`, `src/forms` | The screens and the pop-up forms |
| `src/components` | Pieces every screen shares: the pager, tables, pills, modals, toasts |
| `src/store` | The one object screens call to save (`store.recordPayment(...)`) and `useQuery` to read a page of data |
| `src/api` | The calls to the database functions (`client.rpc('record_payment', ...)`), and `mapping.ts`, which turns database rows into the app's types |
| `src/domain` | The app's types and rules in plain TypeScript: money and dates, the ledger, report reference versions used by test mode |
| `src/i18n/en.ts` | Every word on screen |
| `src/styles` | Colours (`tokens.css`) and layout (`base.css`) |
| `src/assets/images` | Logos used inside the app. The menu and sign-in page use the two `credit-book-icon` files; the two `credit-book-logo` files (with the name) are for later use |
| `public` | Files that need a fixed web address: browser tab and phone icons, `site.webmanifest` (lets people install the app), the link preview picture and `theme.js` |
| `supabase/migrations` | The tables and the database functions, one file per change, applied in name order |
| `supabase/functions/users` | The one piece of server code: creates staff logins and resets passwords, because only a server may hold the secret key |
| `docs` | The SRS, the design spec, the prototype and the database design |

Tests sit next to the code they check (`*.test.ts`); `*.database.test.ts` run the real migrations in an in-memory PostgreSQL (PGlite), so `npm test` needs no Docker.

## Setting up by hand

These are the steps `npm run setup` does for you.

1. Install and check:

   ```sh
   npm ci
   npm test
   npm run build
   ```

2. Start the local database. The first run downloads about 2 GB of Docker images.

   ```sh
   npx supabase start
   ```

   This applies every file in `supabase/migrations` and creates the tables. No data is added; the tables start empty.

   Only the database, sign-in, API and the `users` function run. Studio, storage, realtime and the other extras are switched off in `supabase/config.jsonc`.

3. Create your own owner account; add everyone else later in Settings > Users. Sign-ups are off, so add it with the secret key that `npx supabase status` prints:

   ```sh
   curl -X POST http://127.0.0.1:54321/auth/v1/admin/users \
     -H "apikey: <SECRET_KEY>" -H "Authorization: Bearer <SECRET_KEY>" -H "Content-Type: application/json" \
     -d '{"email":"you@example.com","password":"choose-a-password-1","email_confirm":true}'
   ```

   Then give it a role, in pgAdmin's Query Tool or `docker exec -it supabase_db_credit-book psql -U postgres`:

   ```sql
   insert into public.staff_members (user_id, role, name)
   select id, 'owner', 'Your Name' from auth.users where email = 'you@example.com';
   ```

4. Copy `.env.example` to `.env.local` and fill it in. `npx supabase status` prints the URL and key again.

   ```sh
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY printed by npx supabase start>
   VITE_DEV_EMAIL=you@example.com
   VITE_DEV_PASSWORD=choose-a-password-1
   ```

   With `VITE_DEV_EMAIL` and `VITE_DEV_PASSWORD` set, `npm run dev` signs in with that account and opens straight on the dashboard. Leave them empty to use the sign-in screen. Production builds ignore both and always show the sign-in screen.

5. Run the app and open http://localhost:5173:

   ```sh
   npm run dev
   ```

Everyday database commands:

- `npx supabase db reset` wipes your local data, including your account, and reapplies the migrations. `npx supabase migration up` applies only new migrations and keeps your data.
- `npx supabase stop` stops the database and keeps your data. `npx supabase start` brings it back.
- If Settings > Users says it could not reach the user service, the database was started before that function existed: run `npx supabase stop`, then `npx supabase start`. Your data is kept. Do the same after any change to `supabase/config.jsonc`.
- To browse the tables, connect pgAdmin or another Postgres tool to `127.0.0.1`, port `54322`, database `postgres`, user `postgres`, password `postgres`.

Each developer has their own local database. Share changes as migration files in git, never as database copies, and keep `.env.local` out of git. The local keys are Supabase's standard local defaults.

With both Supabase variables left empty, the app runs in test mode with no database: anything you add is lost on reload.

## Configure Supabase and Cloudflare Pages

1. Create a Supabase project. Apply the SQL files in supabase/migrations in filename order to an empty project, or link it and run `npx supabase db push`. Do not apply seed.sql to it.
2. Disable public sign-ups in Supabase Auth. Publish the function that creates logins: `npx supabase functions deploy users`. Create the first owner in Supabase (Authentication > Users) and add their Auth UUID to public.staff_members with the role owner and their name; they add everyone else in Settings > Users. Both roles can add shops and bills and record cash payments. Only the owner can specify shop credit terms.
3. Use only the publishable key in the browser, never the secret key.
4. Connect the GitHub repo in Cloudflare Pages. Set the build command to npm run build and the output directory to dist. Set NODE_VERSION to 22 and configure both VITE_ variables. Do not set VITE_DEV_EMAIL or VITE_DEV_PASSWORD there. A deployment without the Supabase variables runs in test mode with no database.
5. In `index.html`, change `og:image` to the full address (`https://<your site>/og-image.png`), or WhatsApp shows no picture when the link is shared.
6. Before real balances go in, go through the [Security checklist](#security-checklist).

## Security checklist

Go through this before the live site holds real balances, and again when staff change.

**Supabase project (live).** `supabase/config.jsonc` sets these for the local database only; the live project keeps its own settings in the Supabase dashboard, under Authentication.

- [ ] Sign-ups are off ("Allow new users to sign up"), and anonymous sign-ins are off. Staff accounts are created by the owner only.
- [ ] Passwords are at least 10 characters and must mix letters and digits (the email provider's password settings).
- [ ] "Require current password when changing" is on (the email provider's settings). Without it, someone at an unlocked computer could change the password without knowing it.
- [ ] Every person has their own account; no shared logins. Only people who should manage users and settings have the role Owner in Settings > Users.
- [ ] When someone leaves, deactivate them in Settings > Users; there is no delete. Every database call checks it, so their access stops at once, even if they are still signed in, and their name stays on what they recorded.
- [ ] Decide on the Supabase Pro plan. The app signs people out after 8 hours without activity, but only in their own browser. On Pro, also set the inactivity timeout to 8 hours (Authentication > Sessions), so the server refuses an old session copied elsewhere.
- [ ] The secret key (`sb_secret_...` or `service_role`) is never put in Cloudflare, the browser, `.env.local` of a shared machine, or git. The browser only ever gets the publishable key.

**Cloudflare Pages.**

- [ ] The security headers arrive: open the live site, press F12, and under Network > the page > Headers check for `content-security-policy`. They come from `public/_headers`; see [Security headers](#security-headers).
- [ ] Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set. `VITE_DEV_EMAIL` and `VITE_DEV_PASSWORD` are not set there (production builds ignore them anyway).

**Each developer's computer.**

- [ ] `.env.local` holds a local-only password in plain text (written by `npm run setup`). Use a password that is not used anywhere else, and never put a live-site password in it. It stays out of git (`.gitignore` covers `.env*`); do not copy it to other people or into chat.
- [ ] Local keys printed by `npx supabase status` are Supabase's public local defaults; they only work against your own computer.

## Security headers

`public/_headers` tells Cloudflare Pages to send security headers with every page. The main one, `Content-Security-Policy`, lists what the page may load and talk to: its own files, Google Fonts and Supabase (`https://*.supabase.co`). So a script slipped into the page could not send data anywhere else, and no other site can show Credit Book inside its own page. `src/security.test.ts` checks the important parts.

`npm run dev` and `vite preview` do not send these headers, so test a change before it goes live: build with a `*.supabase.co` URL, serve `dist` with the headers, and use every screen with the browser's console open. Any "Refused to load" message means the list needs the new address. If the live project ever uses a custom domain for Supabase, add it to `connect-src`.

## Working together

Use a separate branch for each change and merge through pull requests. Extend the demo unit tests with each ledger change. Keep migrations additive after they are applied and coordinate schema changes with the other contributor. GitHub Actions runs the same unit tests and build.

## Before handling live balances

Staff record bills, cash and cheque payments (with receipt numbers and staff attribution), credit notes and cheque steps; the owner manages companies, banks, credit terms and the blacklist. The Users screen (staff accounts and roles) and the final sign-in work are the last step still to build: until then, add staff in Supabase as in "Setting up by hand". Statements print for a date range, and the Ageing, Collections and Bank run reports print and export to Excel. The owner can view the audit log and import opening balances from an Excel template (Settings). Each screen asks the database only for what it shows, and lists show 10 rows at a time by default (25, 50 or 100 to choose), so screens stay under 2 seconds with five years of data (NFR-1; timings in [docs/database-design.md](docs/database-design.md)).

Cash payments that exceed the selected open balances are rejected while the advance-credit rule is open. Enter original bill dates when importing opening bills. Existing records without a bill date use the due date as a fallback for allocation order. Existing bills with free-text shop names remain visible and payable. Link them to a verified shop record before using their balances for credit-limit previews.

The demo assumes an uncleared cheque reduces the outstanding balance on receipt and a bounce restores it. Confirm this rule with the distributor before implementing writes. Verify staff access against a test Supabase project and test a daily backup restore before go-live.
