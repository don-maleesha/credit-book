# Credit Book

React, TypeScript and Vite for the frontend. Supabase handles PostgreSQL and staff authentication. This first slice is a read-only collections dashboard with a company filter and computed bill balances. Its demo fixtures contain fictitious shops and take effect when neither Supabase environment variable is set.

## Run locally

Use Node.js 22.12 or newer in the Node 22 release line, then run:

```sh
npm ci
npm test
npm run build
npm run dev
```

## Configure Supabase and Cloudflare Pages

1. Create a Supabase project. Apply the SQL in supabase/migrations to an empty project.
2. Disable public sign-ups in Supabase Auth. Provision users in Supabase, then add each user's Auth UUID to public.staff with the role owner or clerk. Both roles have read access in this slice.
3. Copy .env.example to .env.local and set the project URL and publishable key for local testing. Use only the publishable key in the browser.
4. Connect the GitHub repo in Cloudflare Pages. Set the build command to npm run build and the output directory to dist. Set NODE_VERSION to 22 and configure both VITE_ variables. A deployment without either VITE_ variable serves the sample demo.

## Working together

Use a separate branch for each change and merge through pull requests. Extend the demo unit tests with each ledger change. Keep migrations additive after they are applied and coordinate schema changes with the other contributor. GitHub Actions runs the same unit tests and build.

## Before handling live balances

This slice does not yet provide data-entry forms, customer management, receipt allocation writes, cheque transitions, audit events, statements, or report exports. The dashboard currently loads a single snapshot. Move large report calculations and pagination to the database before validating the five-year data target.

The demo assumes an uncleared cheque reduces the outstanding balance on receipt and a bounce restores it. Confirm this rule with the distributor before implementing writes. Verify staff access against a test Supabase project and test a daily backup restore before go-live.
