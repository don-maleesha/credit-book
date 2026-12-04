# Credit Book

React, TypeScript and Vite for the frontend. Supabase handles PostgreSQL and staff authentication. The collections dashboard has a company filter, calculated bill balances, shop and bill entry, and a cash payment form. Demo changes last until the page reloads. Its demo fixtures contain fictitious shops and take effect when neither Supabase environment variable is set.

## Run locally

Use Node.js 22.12 or newer in the Node 22 release line, then run:

```sh
npm ci
npm test
npm run build
npm run dev
```

## Configure Supabase and Cloudflare Pages

1. Create a Supabase project. Apply the SQL files in supabase/migrations in filename order to an empty project.
2. Enable Google in Supabase Auth. Create a Google OAuth web client and use the Supabase callback URL shown in the Google provider settings as its authorized redirect URI. Enter the client ID and secret in Supabase. If Google's consent screen is in testing mode, add the staff Google accounts as test users. [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. Copy .env.example to .env.local and set the project URL and publishable key for local testing. Use only the publishable key in the browser.
4. Connect the GitHub repo in Cloudflare Pages. Set the build command to npm run build and the output directory to dist. Set NODE_VERSION to 22 and configure both VITE_ variables. A deployment without either VITE_ variable serves the sample demo.
5. In Supabase Auth URL Configuration, set the Site URL to the deployed app and allow the exact local preview URL you use, such as `http://127.0.0.1:5174/`. Open the app on that same origin for sign-in. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
6. Keep public sign-ups disabled. Provision each staff user in Supabase Auth with their exact Google email and confirm the email after verifying it with the staff member. Add the Auth user's UUID to `public.staff` as `owner` or `clerk`. The matching verified Google email is linked to the existing Auth user. Both roles can add shops and bills and record cash payments. Only the owner can specify shop credit terms. [Supabase identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking)

## Working together

Use a separate branch for each change and merge through pull requests. Extend the demo unit tests with each ledger change. Keep migrations additive after they are applied and coordinate schema changes with the other contributor. GitHub Actions runs the same unit tests and build.

## Before handling live balances

This slice records and allocates cash payments, with a receipt number and staff attribution. Company administration, shop editing and blacklisting, cheque entry and transitions, full audit history, statements and report exports are pending. The dashboard currently loads a single snapshot. Move large report calculations and pagination to the database before validating the five-year data target.

Cash payments that exceed the selected open balances are rejected while the advance-credit rule is open. Enter original bill dates when importing opening bills. Existing records without a bill date use the due date as a fallback for allocation order. Existing bills with free-text shop names remain visible and payable. Link them to a verified shop record before using their balances for credit-limit previews.

The demo assumes an uncleared cheque reduces the outstanding balance on receipt and a bounce restores it. Confirm this rule with the distributor before implementing writes. Verify staff access against a test Supabase project and test a daily backup restore before go-live.
