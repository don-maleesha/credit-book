# Credit Book

React, TypeScript and Vite for the frontend. Supabase handles PostgreSQL and staff authentication. The collections dashboard has a company filter, calculated bill balances, shop and bill entry, and a cash payment form.

## Run locally

You need Node.js 22.12 or newer in the Node 22 line (`nvm use` reads `.nvmrc`) and Docker for the local database.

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

   Only the database, sign-in and API run. Studio, storage, realtime and the other extras are switched off in `supabase/config.jsonc`.

3. Create your own staff account. Sign-ups are off, so add it with the secret key that `npx supabase status` prints:

   ```sh
   curl -X POST http://127.0.0.1:54321/auth/v1/admin/users \
     -H "apikey: <SECRET_KEY>" -H "Authorization: Bearer <SECRET_KEY>" -H "Content-Type: application/json" \
     -d '{"email":"you@example.com","password":"choose-a-password","email_confirm":true}'
   ```

   Then give it a role, in pgAdmin's Query Tool or `docker exec -it supabase_db_credit-book psql -U postgres`:

   ```sql
   insert into public.staff (user_id, role)
   select id, 'owner' from auth.users where email = 'you@example.com';   -- or 'clerk'
   ```

4. Copy `.env.example` to `.env.local` and fill it in. `npx supabase status` prints the URL and key again.

   ```sh
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY printed by npx supabase start>
   VITE_DEV_EMAIL=you@example.com
   VITE_DEV_PASSWORD=choose-a-password
   ```

   With `VITE_DEV_EMAIL` and `VITE_DEV_PASSWORD` set, `npm run dev` signs in with that account and opens straight on the dashboard. Leave them empty to use the sign-in screen. Production builds ignore both and always show the sign-in screen.

5. Run the app and open http://localhost:5173:

   ```sh
   npm run dev
   ```

Everyday database commands:

- `npx supabase db reset` wipes your local data, including your account, and reapplies the migrations. `npx supabase migration up` applies only new migrations and keeps your data.
- `npx supabase stop` stops the database and keeps your data. `npx supabase start` brings it back.
- To browse the tables, connect pgAdmin or another Postgres tool to `127.0.0.1`, port `54322`, database `postgres`, user `postgres`, password `postgres`.

Each developer has their own local database. Share changes as migration files in git, never as database copies, and keep `.env.local` out of git. The local keys are Supabase's standard local defaults.

With both Supabase variables left empty, the app runs in test mode with no database: anything you add is lost on reload.

## Configure Supabase and Cloudflare Pages

1. Create a Supabase project. Apply the SQL files in supabase/migrations in filename order to an empty project, or link it and run `npx supabase db push`. Do not apply seed.sql to it.
2. Disable public sign-ups in Supabase Auth. Provision users in Supabase, then add each user's Auth UUID to public.staff with the role owner or clerk. Both roles can add shops and bills and record cash payments. Only the owner can specify shop credit terms.
3. Use only the publishable key in the browser, never the secret key.
4. Connect the GitHub repo in Cloudflare Pages. Set the build command to npm run build and the output directory to dist. Set NODE_VERSION to 22 and configure both VITE_ variables. Do not set VITE_DEV_EMAIL or VITE_DEV_PASSWORD there. A deployment without the Supabase variables runs in test mode with no database.

## Working together

Use a separate branch for each change and merge through pull requests. Extend the demo unit tests with each ledger change. Keep migrations additive after they are applied and coordinate schema changes with the other contributor. GitHub Actions runs the same unit tests and build.

## Before handling live balances

This slice records and allocates cash payments, with a receipt number and staff attribution. Company administration, shop editing and blacklisting, and cheque entry and transitions are pending. Statements print for a date range, and the Ageing, Collections and Bank run reports print and export to Excel. The owner can view the audit log and import opening balances from an Excel template (Settings). Each screen asks the database only for what it shows, and lists show 10 rows at a time by default (25, 50 or 100 to choose), so screens stay under 2 seconds with five years of data (NFR-1; timings in [docs/database-design.md](docs/database-design.md)).

Cash payments that exceed the selected open balances are rejected while the advance-credit rule is open. Enter original bill dates when importing opening bills. Existing records without a bill date use the due date as a fallback for allocation order. Existing bills with free-text shop names remain visible and payable. Link them to a verified shop record before using their balances for credit-limit previews.

The demo assumes an uncleared cheque reduces the outstanding balance on receipt and a bounce restores it. Confirm this rule with the distributor before implementing writes. Verify staff access against a test Supabase project and test a daily backup restore before go-live.
