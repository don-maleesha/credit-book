# Credit Book: design spec for the React app

This spec describes the client mockup (`mockups/credit-book-prototype.html`, published at https://claude.ai/artifact/DALtrsoFAK7FBjoUdR4JFs) so the React app can be built to match it.

Copy the prototype HTML into the repo (for example `docs/credit-book-prototype.html`) and open it in a browser next to this file. The prototype shows the look and the layout. This file gives the exact values.

**Order of authority:** SRS (`docs/credit-book-srs.pdf`), then this spec, then the prototype. Section 2 lists every place where the SRS changes what the prototype shows. Build to the SRS version in those places.

**Company names:** the prototype uses Raigam, Wijaya Products, Prima and Samahan as placeholders. The client has not confirmed the real list. Load companies from the database, and never hard-code names. Show company names as plain text only, never as logos or in brand colours.

---

## 1. Design intent

- **Calm and simple.** The main user is not confident with computers. The client asked that the design should not overwhelm them. Use one soft-blue accent, light grey surfaces, gentle shadows and plenty of white space.
- **One thing at a time.** Each screen has one clear job, and summaries come before detail.
- **Colour always comes with words.** Every status shows as a coloured pill with its name in it. Red appears only for overdue bills, bounced cheques, blacklisted shops and errors.
- **Plain words.** Use "Money to collect", not "Receivables". Use "Cheques to deposit", not "PDC register". Use "Record payment", not "Post receipt".

---

## 2. Where the SRS overrides the prototype

| Topic | Prototype | Build this (SRS) |
|---|---|---|
| Body text | 14px | **Below 760px wide: 16px minimum** (UX-2), with the phone type sizes in section 4. **At 760px and wider: the prototype's sizes exactly** (14px body). Decided with the client on 03/12/2026 because 16px text and 44px controls felt too big on desktop. |
| Buttons, inputs, selects, tabs, chips, menu items | 30 to 38px tall | **Below 760px wide: 44px minimum height** (UX-2), small table buttons included. **At 760px and wider: the prototype's sizes exactly.** |
| Dates | `28 Nov 2026` | **`dd/mm/yyyy`**, for example `28/11/2026` (UX-11). Short forms such as "26 Nov" become `26/11`. |
| Amounts | `Rs 12,500` | **`Rs 12,500.00`**, always with two decimals (UX-11). Use `Intl.NumberFormat('en-LK', {minimumFractionDigits: 2, maximumFractionDigits: 2})` with the prefix `Rs `. Amount inputs open the number keypad on phones (`inputmode="decimal"`). |
| Pending bill pill | Blue | **Grey** (UX-5) |
| Partly paid bill pill | Amber | **Blue** (UX-5) |
| Bill number | One number, such as `RG-24312`, suggested per company | **Two numbers** (FR-11, FR-12, BR-5): a system reference `BL-000123` (global, assigned on save, read-only) and the **printed bill number** typed from the paper bill (required, text as typed, unique per company). Show both on lists, the bill page and statements, and make both searchable. |
| Cheque number | 6 to 8 digits allowed | **Exactly 6 digits** (BR-7). Strip spaces, keep leading zeros, store as text. Block saving with the message "Cheque number must be 6 digits". A duplicate, a stale cheque (dated more than 6 months ago) or a cheque post-dated by more than 90 days is a warning the clerk can accept. |
| Home screen actions | New bill and Record payment | **Same as the prototype:** + New bill and + Record payment in the heading area. The client chose this on 08/12/2026 instead of the four big actions of UX-4. |
| Blacklisted shop | Not in prototype | Red **Blacklisted** tag on the customer list, the customer page, and the new bill and payment forms (FR-32). It is a reminder only and never blocks anything. |
| Confirmations | Mark bounced happens straight away | **Confirm first** with a plain summary for mark bounced and cancel bill (UX-9). Show a success message after every save. |
| New bill form | Customer first | **Either order** (FR-10). Pick the company first and only shops that deal with it are listed. Pick the shop first and only its companies are offered. |
| Payment | Can apply across bills of one company | **One payment covers one company** in release 1 (SRS). This matches the prototype. |
| Distributor | "Sample Distributors, Kurunegala" | The real client is in Kandy. Take the name and town from settings. |
| Roles | Not shown | Owner/Admin and Office clerk. Hide actions the role is not allowed to use. Do not show them disabled. |

---

## 3. Colour tokens

Define every colour as a CSS custom property on `:root`. Dark mode overrides the same names. Components only use tokens, never raw hex values.

Navy is the brand colour (buttons, links, menu) on a tinted near-white page. Green, amber and red are only for status, so a button never looks like a status. Dark mode uses a light blue instead of navy, which would not show.

### 3.1 Light (default)

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#f8fafc` | Page background |
| `--surface` | `#ffffff` | Cards, panels, modals, inputs on cards |
| `--surface-2` | `#f1f5f9` | Inset areas, segmented control track, table row hover, hero side panel, bar track |
| `--line` | `#e2e8f0` | Borders and table dividers |
| `--fg` | `#0f172a` | Main text |
| `--muted` | `#55637a` | Secondary text, labels, table headers. Check AA contrast at the final sizes. |
| `--accent` | `#1b3a5c` | Primary buttons, links, active nav, "Not yet due" bar |
| `--accent-strong` | `#0b2545` | Primary button hover, active nav text |
| `--accent-soft` | `#e6edf5` | Avatar circles, light accent fills |
| `--accent-fg` | `#ffffff` | Text on `--accent` |
| `--ok` / `--ok-soft` | `#047857` / `#ecfdf5` | Paid, Cleared, credits on statements, "All clear" |
| `--ok-fill` | `#10b981` (both themes) | Emerald bars and dots for money received. Never for words: only 2.5:1 on white |
| `--warn` / `--warn-soft` | `#a84b08` / `#fffbeb` | Deposited, cheques to bank, due today, credit limit at 80% or more |
| `--bad` / `--bad-soft` | `#b91c1c` / `#fef2f2` | Overdue, Bounced, Blacklisted, errors, credit limit over 100% |
| `--info` / `--info-soft` | `#1d4ed8` / `#e8f0fe` | **Partly paid** (SRS) |
| `--neutral` / `--neutral-soft` | `#475569` / `#eef2f6` | **New token for Pending** (SRS grey) and In hand cheques |
| `--bar-a` | `#1b3a5c` | Chart: not yet due |
| `--bar-b` | `#e8877e` | Chart: overdue (a softer red so the bar does not alarm) |
| `--shadow` | `0 1px 2px rgba(15,23,42,.04), 0 6px 24px rgba(15,23,42,.05)` | Cards, panels, active nav item |

### 3.2 Dark

The user chooses **System** (the default: follows the device), **Light** or **Dark**, kept in that browser. The switch is in the signed-in user's panel at the top right (section 6.1), and on the sign-in page. Light and Dark set `data-theme` on `<html>`; System sets nothing. Dark applies under `@media screen and (prefers-color-scheme: dark)` and under `[data-theme="dark"]`, with `color-scheme: dark`. Printing always uses the light colours.

| Token | Hex |
|---|---|
| `--bg` | `#0b1220` |
| `--surface` | `#121c2e` |
| `--surface-2` | `#1a273d` |
| `--line` | `#2a3a52` |
| `--fg` | `#e2e8f0` |
| `--muted` | `#9aa8bd` |
| `--accent` / `--accent-strong` | `#a9c7ea` / `#c6dbf4` |
| `--accent-soft` / `--accent-fg` | `#1f3352` / `#0b2545` |
| `--ok` / `--ok-soft` | `#4ade9f` / `#0f2f27` |
| `--warn` / `--warn-soft` | `#f5bd5c` / `#352a12` |
| `--bad` / `--bad-soft` | `#f59a93` / `#3b1f21` |
| `--info` / `--info-soft` | `#7db0ff` / `#1a2f55` |
| `--neutral` / `--neutral-soft` | `#b0bccd` / `#253247` |
| `--bar-a` / `--bar-b` | `#a9c7ea` / `#f08a82` |
| `--shadow` | `0 1px 2px rgba(0,0,0,.3)` |

The modal backdrop is `rgba(15,23,42,.5)` in both themes.

### 3.3 Status pills

A pill is a rounded label (radius 99px) with a 6px dot in the text colour, the status word, a soft background and strong text. The label is always the word in the table below, never a colour alone.

| Kind | Status | Background / text |
|---|---|---|
| Bill | Paid | `--ok-soft` / `--ok` |
| Bill | Partly paid | `--info-soft` / `--info` (blue, SRS) |
| Bill | Pending | `--neutral-soft` / `--neutral` (grey, SRS) |
| Bill | Overdue | `--bad-soft` / `--bad` |
| Bill | Cancelled | `--neutral-soft` / `--neutral`, with the row struck through (BR-6) |
| Cheque | In hand (stored as Received) | `--neutral-soft` / `--neutral`. The prototype used blue, but blue now means Partly paid. |
| Cheque | Deposited | `--warn-soft` / `--warn` |
| Cheque | Cleared | `--ok-soft` / `--ok` |
| Cheque | Bounced | `--bad-soft` / `--bad` |
| Shop | Blacklisted | Red tag: `--bad-soft` / `--bad`, square-ish (radius 5px), with the word "Blacklisted" and the company names if it applies to only some |

**Company label:** plain text in a small chip with background `--surface-2`, text `--fg`, radius 5px and weight 600. Every company gets the same style.

**Small inline tags** (under dates and amounts) are plain coloured text, not pills:
- "45 days overdue": `--bad`, weight 600
- "Due today": `--warn`, weight 600
- "Due in 12 days": `--muted`
- "Cheque not yet cleared": `--warn`, weight 600
- "Cheque bounced": `--bad`, weight 600

---

## 4. Typography

- **Headings and big numbers:** Manrope, weights 600, 700 and 800.
- **Body and UI:** Inter, weights 400, 500 and 600.
- Load both from Google Fonts, or self-host them with `@fontsource`. Fall back to `ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`.
- **All numbers** in tables, cards and amounts use `font-variant-numeric: tabular-nums`, so the digits line up.
- Headings use `text-wrap: balance` and `letter-spacing: -0.01em`.

**Type scale.** At 760px and wider, use the prototype column exactly. Below 760px, use the phone column (SRS UX-2: 16px base).

| Role | Prototype (760px and wider) | Phone (below 760px) | Font / weight |
|---|---|---|---|
| Body, table cells, inputs | 14px | **16px**, line height 1.5 | Inter 400 |
| Page title (h1) | 24.8px (20.8px at 560px and below) | **28px** (24px at 560px and below) | Manrope 800 |
| Dashboard greeting | 27px | **30px** | Manrope 800 |
| Section title (h2) | 16.8px | **19px** | Manrope 700 |
| Hero amount ("Money to collect") | 41.6px (33.6px at 700px and below) | **34px** | Manrope 800, `letter-spacing: -0.02em` |
| Stat amount (company cards, side stats, summary) | 20 to 22px | **22px** | Manrope 800 |
| Labels, eyebrows, table headers | 10 to 12px uppercase | **13px**, uppercase, `letter-spacing: .06em`, weight 600, `--muted` | Inter 600 |
| Secondary line under a cell | 11 to 12px | **14px**, `--muted` | Inter 400 |
| Pill text | 10.6px | **13px**, weight 600 | Inter 600 |
| Button text | 14px | **16px**, weight 600 | Inter 600 |

Below 760px, do not use text smaller than 13px anywhere. At 760px and wider, the prototype's smaller labels (down to about 11px) are allowed.

---

## 5. Spacing, radius and elevation

- **Spacing steps:** 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 26 and 28px. Use `gap` on flex and grid containers instead of margins.
  - Section gap on the dashboard: 22px
  - Card grid gap: 14 to 16px
  - Panel padding: 16px (cards) and 26 to 28px (hero)
- **Side gutter:** at least 16px on every screen width.
- **Radius:**

  | Element | Radius |
  |---|---|
  | Hero | 18px |
  | Panels, cards, modals, to-do tiles | 14px |
  | KPI boxes, buckets, allocation box | 10 to 12px |
  | Buttons, inputs, nav items, segmented control | 8 to 9px |
  | Small table buttons | 6px |
  | Company chips, tags | 5px |
  | Pills, filter chips | 99px |

- **Elevation:** cards and panels have a 1px `--line` border plus `--shadow`. Modals have the shadow `0 20px 60px rgba(0,0,0,.25)`. Use only these levels.
- **Focus:** a 2px `--accent` outline with a 2px offset on every focusable element.
- **Motion:** only the toast slides up, over 0.2s. Respect `prefers-reduced-motion`.

---

## 6. App shell

### 6.1 Desktop (wider than 820px)

The page is a two-column grid, `208px | 1fr`, with a 28px gap. It fills the window at every size, with a 16px edge (24px from 1200px wide). It has 16px padding at the top and 40px at the bottom.

**Left menu.** It is sticky, 16px from the top. From top to bottom:

1. **Brand.** The logo, a 34px square (`--brand-icon`: navy in light, pale blue in dark; files in `src/assets/images/`). It replaces the prototype's "CB" square. Next to it, "Credit Book" in Manrope 1.05rem, with the distributor name and town below in 12px `--muted`.
2. **Menu.** Five items, which keeps to the SRS limit of 5 to 6 (UX-1): Dashboard, Bills, Cheques, Customers, Reports. Reports holds three pages as tabs (Ageing, Collections, Bank run list), so adding reports does not lengthen the menu. The owner also sees a sixth, **Settings**, with tabs: Companies and banks, Opening balances, Audit log (users join in the last step). On phones the tab bar keeps the five tabs, because six do not fit at the 13px minimum, and the owner reaches Settings from a small button in the top bar.
   - Each item has an 18px line icon (stroke 1.8, `--muted`) and a text label.
   - Item padding is 9px × 10px with radius 8px. Below 760px the item is at least 44px tall.
   - Hover: `--surface-2` background.
   - Active: `--surface` background, `--shadow`, `--accent-strong` text, weight 600.
   - **Count badges** on the right, as small rounded chips (`--warn-soft` / `--warn`):
     - Bills shows the number of overdue bills.
     - Cheques shows the number of cheques that are ready to deposit (the cheque date has arrived and they are still in hand).
     - On phones the same counts sit on the tab bar icons (FR-39), shown as 99+ above 99.
     - The counts and the dashboard refresh after every save, every 5 minutes, and when the user comes back to the app.
3. **The prototype note box (dashed border) is only for the demo.** Leave it out of the real app. The signed-in user is at the top right of the top bar instead: a button with their initial and name opens a small panel with the full name, the role, the theme switch, Change password and, last and set apart, Sign out. Test mode has the same panel without the last two. Change password asks for the current password, then the new one twice (FR-29). On phones the panel opens above the tab bar, within reach of a thumb.

**Top bar** (above the main column). It is sticky at the top, has the `--bg` background, 6px top and 14px bottom padding, and a 26px margin below. From left to right:
- The label "COMPANY" (0.72rem uppercase, `--muted`; 13px below 760px).
- The **company switcher**: a segmented control with a `--surface-2` track, radius 9px and 3px padding. The buttons are "All companies" followed by one button per company. The selected button has a `--surface` background, `--shadow`, `--fg` text and weight 600. The others are `--muted`. The switcher scrolls sideways inside its own container if it is too wide.
- On the right: "Today, dd/mm/yyyy" in `--muted`, then the signed-in user's button, always last.

**The company switcher filters every screen:** the dashboard, bills, cheques, customers (only shops that deal with that company), the statement and ageing. It also preselects the company in the New bill and Record payment forms. Keep the choice while the user moves between screens.

**Sign-in page.** One box labelled "Username or email", then the password. Staff type a username; the hidden email behind it is never shown. After 8 hours without a click, tap or key press the person is signed out (FR-27), and this page says why. The first click after that does nothing else.

### 6.2 Phone (820px or narrower)

- The left menu is hidden. The top bar shows a small brand (the logo at 28px with "Credit Book"), Settings for the owner and the signed-in user's button (only the initial at 480px or less), then the company switcher on a full-width row below it. The date is hidden.
- A **bottom tab bar** is fixed to the bottom. It has a `--surface` background with a 1px `--line` top border, and adds the safe-area inset to its bottom padding. It has five equal tabs: a 20px icon over a text label (Dashboard, Bills, Cheques, Customers, Reports). The active tab is `--accent` and the others are `--muted`. Below 760px each tab is at least 44px tall, with a 13px label.
- Add bottom padding to the page of the bar height plus 84px, so the bar never covers content.

### 6.3 Breakpoints

| Width | Changes |
|---|---|
| 1060px or less | Company cards: 2 columns. To-do tiles: 1 column. Two-panel rows: 1 column. Summary boxes: 2 columns. |
| 820px or less | Phone shell (section 6.2). |
| 700px or less | Dashboard hero stacks; the side stats move under the main figure. |
| 560px or less | Forms go to one column. Ageing buckets: 2 columns. h1 is 24px. |

**Tables** never make the page scroll sideways. Each table sits in its own container with `overflow-x: auto`. On the Bills and Cheques tables, the shop, note and company text wraps so the table fits a 1280px screen without scrolling sideways. On phones, consider turning the bills and customers tables into stacked cards.

---

## 7. Screens

All amounts and dates below use the SRS formats.

### 7.1 Dashboard (home)

The heading area holds "Good morning" (or afternoon or evening, from the clock) and, below it, "dd/mm/yyyy · All companies" or the selected company's name.

**Two buttons on the right of the heading, as in the prototype:** + New bill (secondary) and + Record payment (primary). The client chose these on 08/12/2026 instead of the four big actions of UX-4.

Then four sections, 22px apart:

1. **Hero card, "Money to collect".** A two-part card with radius 18px.
   - **Main part** (about 60% of the width):
     - Eyebrow "MONEY TO COLLECT"
     - The big total outstanding
     - A 10px split bar: not yet due in `--bar-a`, overdue in `--bar-b`, with a 3px gap between the parts
     - A legend with two figures: "Not yet due" and "Overdue", each with a dot and the amount
   - **Side part** (`--surface-2` background): two stats, "Collected this month" (cash plus cleared cheques) and "Cheques waiting to clear" (in hand plus deposited).
2. **"Needs your attention".** Three tiles in a row. Each tile has a 42px rounded square holding the count, a title, a one-line summary and a "›" on the right. The whole tile links to the matching list.
   - **Overdue bills**: count in `--bad-soft`. Summary: "Rs X to follow up", or "Nothing overdue". Opens Bills filtered to Overdue.
   - **Cheques to bank**: count in `--warn-soft`. Summary: "Rs X ready to deposit", or "None ready today". Opens Cheques on the In hand tab.
   - **Bounced cheques**: count in `--bad-soft`, or `--ok-soft` when there are none. Summary: "Rs X to collect again", or "All clear". Opens Cheques on the Bounced tab.
3. **"By company"** (only when "All companies" is selected). One card per company, in four columns. Each card shows the company name in `--muted`, the outstanding amount (22px Manrope 800), and "Rs X overdue" in `--bad` (or "Nothing overdue"). Clicking a card sets the company switcher to that company.
4. **"Follow up first"**, with a link "All overdue bills ›" on the right. A list of the 5 most overdue bills. Each row shows:
   - A 36px round avatar with the shop's initials (`--accent-soft` / `--accent`)
   - The shop name (weight 600), and below it: town · printed bill number · company · phone
   - On the right: the balance (weight 700), and below it "N days late" in `--bad`

   Clicking a row opens the bill. When nothing is overdue, show "No overdue bills. Well done."

### 7.2 Bills list

- **Header:** the title "Bills", the subtitle "Every credit bill issued, with what has been received against it.", and the buttons + New bill (secondary) and + Record payment (primary).
- **Toolbar inside the panel:**
  - A search box ("Search bill number or shop") that filters as you type. It matches the system reference, the printed number, the shop name and the town.
  - Filter chips with counts: All, Pending, Partly paid, Overdue, Paid. The selected chip is filled `--fg` with `--bg` text.
- **Table columns:** Bill (printed number in bold, with the system reference underneath in `--muted`), Shop (with the town underneath), Company, Bill date, Due date (with a status tag underneath), Amount, Received ("—" when nothing has been received), Balance, Status (pill, plus "Cheque bounced" underneath when one has bounced).
- Sort newest first. Clicking a row, or pressing Enter on it, opens the bill.
- **Empty state:** "No bills match this view."

### 7.3 Bill page

- **Breadcrumb:** "Bills / {printed number}".
- **Title:** "Bill {printed number}" with the status pill. The system reference sits next to it in `--muted`. The subtitle is the shop name (linked), the town and the company.
- **Action:** + Record payment (only when there is a balance). Admin also gets Correct and Cancel bill. Cancelling asks for a reason and a confirmation. On a cancelled bill, Admin gets **Restore bill** instead (also with a reason): the bill is owed again, and its history and the shop statement keep the cancel, then the restore.
- **Left panel, "Amounts":**
  - Three figures: Bill amount, Received (`--ok`) and Balance (`--bad` when more than zero).
  - A 10px progress bar: cash and cleared amounts in `--ok`, cheques not yet cleared in `--warn`, with a legend underneath.
  - A details grid: Bill date, Due date, Credit period, Route, Shop owner, Phone.
- **Right panel, "History":** a vertical timeline with a 14px dot per event, a 2px connecting line, the event text, and "date · detail" underneath. Dot colours:
  - Bill issued: accent
  - Cash received: ok
  - Cheque received or deposited: warn
  - Cheque cleared: ok
  - Cheque bounced: bad, "Rs X added back"
  - Due date passed: bad
- **"Payments against this bill" table:** Received on, Method, Reference (bank and cheque number, with the cheque date underneath, or the receipt number), Amount, Cheque status (pill), and actions (see section 7.5).

### 7.4 New bill (modal)

The modal is up to 620px wide with radius 14px. It has a header with the title and a × button, a scrolling body, and a footer with the error message on the left and Cancel and **Save bill** on the right.

Fields, in two columns (one on phones):
- **Company** and **Customer.** Either can be picked first (FR-10). Customer search accepts a name, town or route. If the shop is blacklisted, show the red tag beside it.
- **System reference:** read-only and shown as "BL-000124 (assigned on save)".
- **Printed bill number:** required. Help text: "Type it exactly as printed on the bill."
- **Bill amount (Rs):** number keypad on phones.
- **Bill date:** defaults to today.
- **Credit period (days):** defaults to the shop's period.
- **Due-date box:** shows "Due date: dd/mm/yyyy". Below it, a plain sentence: "{Shop} owes Rs X now, Rs Y with this bill. That is N% of the Rs L credit limit."
  - The percentage turns `--warn` at 80% or more and `--bad` above 100%, with "Over the credit limit."
  - Add "N bills are already overdue." when there are any.
  - A limit of 0 means no limit, so hide the percentage.
  - This is a warning only and never blocks saving.
- **Errors**, shown next to the field (UX-8):
  - "Enter the printed bill number."
  - "Bill number AB-1043 already exists for {Company} (BL-000098). Check the printed bill."
  - "Enter the bill amount."
- **On save:** open the new bill and show the toast "Bill {number} added for {Shop}, Rs X due dd/mm/yyyy".

### 7.5 Record payment (modal)

- **Customer** and **Company.** The company choices are limited to the shop's companies.
- **Paid by:** a segmented control with Cash and Cheque.
- **Amount (Rs)** and **Received on** (defaults to today).
- **Cheque fields** (only for a cheque):
  - Cheque number: 6 digits.
  - Bank: a list of Sri Lankan banks.
  - Cheque date: defaults to today. Help text: "Set a later date for a post-dated cheque. It will show under cheques to deposit on that day."
- **"Apply to bills (oldest first)"** box. It lists the shop's open bills for that company, oldest first, all ticked by default (UX-6). Each row shows:
  - A checkbox
  - The printed number, with the date and "N days overdue" or "due dd/mm" underneath
  - "bal Rs X" (hidden on phones)
  - The amount applied to that bill

  The header shows "Fully applied" (`--ok`) or "Rs X not applied" (`--warn`). The SRS keeps an extra amount as shop credit. Show "Rs X will be kept as credit for this shop".
- **Errors:**
  - "Enter the amount received."
  - "Tick at least one bill to apply this payment to."
  - "Cheque number must be 6 digits."
- **Warnings the clerk can accept:** a duplicate cheque, a stale cheque, or a cheque post-dated by more than 90 days.
- **On save:** show the toast "Cheque of Rs X recorded against {bill numbers}" or "Cash payment of Rs X recorded…". Cash and cheques reduce the bill balance as soon as they are received. A cheque that has not cleared shows "Cheque not yet cleared" until it clears.

### 7.6 Cheques

- **Header:** the title "Cheques" and the subtitle "Track each cheque from the day you collect it until it clears. A bounced cheque reopens its bills."
- **Tab chips** with counts: In hand, Deposited, Cleared, Bounced, All. On the right: "Rs X in this view".
- **Table columns:**
  - Cheque date, with a note underneath:
    - "Ready N days ago" (bad)
    - "Deposit today" (warn)
    - "Post-dated, deposit tomorrow" or "Post-dated, deposit in N days"
    - "Deposited dd/mm" or "Cleared dd/mm"
    - "{reason}, dd/mm" (bad)
  - Cheque number (bold) with the bank underneath
  - Shop with the town underneath
  - Company
  - For bills (links)
  - Amount
  - Status pill
  - Action
- **The In hand tab** sorts the earliest cheque date first. The other tabs sort the newest first.
- **Actions:**
  - In hand, once the cheque date has arrived: **Deposit**. A post-dated cheque cannot be deposited before its date (SRS), so show no button for it.
  - Deposited: **Cleared** and **Bounced** (red text).
  - **Bounced** opens a confirmation: "Mark cheque 403034 (Rs 5,000.00, HNB) as bounced? Bill WP-11872 will be reopened." It asks for a reason (Refer to drawer, Payment stopped, Account closed, Other).
- **Toasts:** "Cheque 403034 marked deposited." and "Cheque 403034 marked bounced. WP-11872 reopened."

### 7.7 Customers

- **Header:** "Customers". The subtitle is "Shops you supply on credit, with their balance against their credit limit." or "N shops that deal with {Company}…". The action is **+ New customer**.
- **Table columns:**
  - Shop (bold name, with the town and phone underneath, and a Blacklisted tag when it applies)
  - Companies (chips that wrap)
  - Route
  - Outstanding
  - Overdue (`--bad`)
  - Oldest overdue ("N days": warn up to 30 days, bad after that, or "None")
  - Credit limit used: a 7px bar coloured accent, warn at 80% or more, or bad at 100% or more, with the percentage and "Rs X of Rs L" underneath
- Sort by outstanding, largest first. Clicking a row opens the customer.
- **New customer modal fields:**
  - Shop name and Town (both required)
  - Owner and Phone
  - Route (from a list)
  - **Companies this shop deals with** (tick chips, at least one). Help text: "Only these companies can be chosen when you add a bill or a payment for this shop."
  - Credit limit (Rs), which only admin can edit later
  - Credit period (days)
- **New customer errors:**
  - "Enter the shop name."
  - "Enter the town."
  - "Tick at least one company."
  - "This shop is already in the system."

### 7.8 Customer page (statement)

- **Breadcrumb:** "Customers / {Shop}".
- **Title:** the shop name. Subtitle: town · owner · phone · route. On the next line: "Deals with" followed by the company chips, and the Blacklisted tag with its reason when it applies.
- **Actions:** + New bill and + Record payment.
- **Four summary boxes:**
  - Outstanding, with the number of open bills
  - Overdue (`--bad`), with "Oldest N days late"
  - Credit limit used (%), with "Rs X of Rs L, all companies" and `--warn` at 80% or more
  - Cheques not yet cleared, with the count and the credit period
- **"Ageing" panel:** five buckets by days past the due date: Not yet due, 1–30 days, 31–60 days, 61–90 days, Over 90 days. A bucket with money in it is shaded: 1–30 in warn, 31 days and over in bad.
- **"Statement" table:** Date, Reference, Details, Debit, Credit (`--ok`), Balance (a running total).
  - Bills are debits.
  - Payments are credits, with "(not yet cleared)" for uncleared cheques.
  - A bounced cheque adds a debit row: "Cheque returned: {reason}".
  - Cancelled or reversed rows stay visible and struck through.
  - The footer reads "Balance as at dd/mm/yyyy".
  - **From and To dates** (FR-40), empty by default. With a From date the table opens with a "Balance brought forward" row; lines after To are left out and the footer gives the balance as at To.
  - **Print or save as PDF** prints the shop name, the statement and a "Credit Book · company · Printed dd/mm/yyyy" line; the summary boxes, ageing panel and buttons are left off the paper.

### 7.9 Reports

Three pages under the one Reports menu item, with chip tabs at the top: Ageing, Collections, Bank run list. Each has **Export to Excel** (an .xlsx with a bold, frozen header row and amounts as numbers) and **Print or save as PDF** (FR-41). On paper the menu, tabs, filters and buttons are hidden and a "Credit Book · company · Printed dd/mm/yyyy" line shows under the title.

**Collections** (FR-41, cash reconciliation): From and To dates, from the 1st of this month to today by default.
- A summary table: one row per company with Cash, Cheques and Total, the number of payments under the company, and a totals row. Reversed payments and returned cheques are not counted.
- Below it every payment received in the dates, oldest first: Received, Receipt, Shop, Company, Method, Cheque (number · bank), Status, Amount. Reversed payments and returned cheques stay in the list, struck through and tagged "not counted".
- At most 2,000 rows are listed; past that a note asks to narrow the dates. The totals always cover the whole range.

**Bank run list** (FR-42): cheques in hand whose cheque date has come, earliest first, for one trip to the bank. "Dated up to" is today by default. Columns: Cheque date, Cheque, Bank (branch underneath), Shop, Company, Receipt, Amount, with the count and total. The Cheques page links to it from the In hand tab.

#### Ageing

- **Title:** "Ageing report". Subtitle: "Outstanding balances grouped by how many days they are past the due date. As at dd/mm/yyyy."
- **Five summary buckets**, each with its amount and "N% of total".
- **Table:** Shop, the five bucket columns, and Total.
  - Empty cells show "—" in `--muted`.
  - The 1–30 column uses a `--warn-soft` tint.
  - The 31-days-and-over columns use a `--bad-soft` tint with `--bad` text.
  - A totals row sits in the footer.
  - Shops with the most money 31 days or more late come first.
  - Clicking a row opens the customer.

### 7.10 Settings (owner only)

Chip tabs at the top, as on Reports: **Companies and banks**, **Users**, **Opening balances**, **Audit log**.

**Users** (FR-28, FR-29):
- A table of everyone who has ever had access, active people first: Name ("You" under your own), Signs in as, Role, Status, and Edit, Reset password, Deactivate or Reactivate. Your own row has only Edit.
- **Add user** asks for the name, username, role (office clerk unless changed) and a first password. The username is fixed once created, and the form says so.
- The owner types the password in plain sight and tells the person; it is never shown again. At least 10 characters, with letters and digits.
- **Deactivate** asks first. There is no delete: the name stays on what the person recorded.
- You cannot change your own role or deactivate yourself, so there is always an owner.

**Opening balances** (FR-47), for go-live:
- **Download template** gives an Excel workbook with a "How to fill" sheet and three sheets with their headings in row 1: Shops, Bills (open bills, with "Already paid (Rs)"), Cheques (In hand or Deposited, with "For bills"). Cheque number and bill number columns are formatted as text so Excel keeps leading zeros.
- **Upload filled template** reads the file in the browser and shows a **preview**: the totals (new shops, open bills and their amount, already paid, cheques), then either "N problems to fix before importing" with a Sheet / Row / Problem table, or "No problems found" with the rows to be saved, sheet by sheet. Notes that are not problems (a shop already in Credit Book, a cheque worth more than its bills) are listed under "For your information".
- **Import** is shown only when there are no problems, and asks to confirm (UX-9). The whole file is saved in one go or not at all.
- What was already paid on a bill becomes an **Opening balance** payment (`OB-000123`). It has no received date, sits under its bill on the statement as "Paid before Credit Book on {bill}", and is left out of Collections.

**Audit log** (FR-46): every change, newest first, a page at a time.
- Filters: a search box (reference, printed bill number or shop name), kind of record, user, From and To.
- Columns: When (date, time underneath), User (name, email if they have no name, or System), Record (kind and reference; bills and shops link to their page), Action (Added, Changed, Corrected, Cancelled, Reversed, Imported, Deposited, Cleared, Bounced), Changes (one line per field: "amount: Rs 100.00 → Rs 90.00", and the reason in italics).
- Nothing on this page can change the log (NFR-6). Test mode keeps no log and says so.

---

## 8. Shared components

| Component | Spec |
|---|---|
| Button | 8px × 14px padding (44px minimum height below 760px), radius 8px, weight 600. **Secondary:** `--surface` background with a `--line` border, which darkens to `--muted` on hover. **Primary:** `--accent` background with `--accent-fg` text, `--accent-strong` on hover. **Danger:** red text on secondary. |
| Input / select | 8px × 10px padding (44px minimum height below 760px), `--bg` fill, `--line` border, radius 8px. The label sits above in 0.78rem weight 600 `--muted` (13px below 760px). Help text sits below in 0.74rem `--muted` (14px below 760px). The error sits below in `--bad`. **Required fields** show *(required)* after the label, in weight 400 `--muted` (words, not a red asterisk, per UX-5), and the control has `aria-required="true"`. A form with any required field starts with the line "Fields marked (required) must be filled in." Optional fields carry no marker. This follows the USWDS and Nielsen Norman Group guidance: mark required fields explicitly, explain the marker at the top, and pair it with a programmatic flag. |
| Segmented control | Used for the company switcher and Cash/Cheque (section 6.1). Option padding 6px × 12px; below 760px each option is at least 44px tall. Use `role="radiogroup"` where it holds a choice. |
| Filter chip | Radius 99px with a `--line` border and a count in `--muted`. Selected: `--fg` background with `--bg` text. |
| Panel | `--surface` background, `--line` border, radius 14px, `--shadow`. The header has 14px × 16px padding with the h2 on the left and a link on the right. |
| Table | Headers are 0.72rem uppercase `--muted` (13px below 760px) with a `--line` bottom border. Cells have 10px × 12px padding with a `--line` divider. Numbers are right-aligned and tabular. A clickable row has a pointer cursor and a `--surface-2` hover, is focusable, and opens on Enter. |
| Modal | Backdrop as in section 3.2. Up to 620px wide, 40px from the top, and scrolls if tall. Esc and × close it. Focus moves to the first field. |
| Toast | Fixed bottom-centre, 24px plus the safe-area inset. `--fg` background with `--bg` text, radius 10px, weight 600. Shows for about 3 seconds. Use `role="status"`. |
| Pager | Under every list that has rows: Bills, Customers, Cheques, the audit log, the Ageing, Collections and Bank run reports, the statement and the import preview. Left: "11–20 of 1,234". Right: **Rows per page** (10 by default; 25, 50 or 100, one choice for every list, remembered in the browser), then **‹ Previous**, the page numbers and **Next ›**. The current page is an `--accent` button with `aria-current="page"`; Previous and Next are greyed out on the first and last page. Long runs fold into "…": the first and last pages and one page either side of the current one stay (1 … 5 6 7 … 12). When a page shows more than 25 rows, a compact copy (count and page buttons) also sits above the table. **Phones:** icon-only ‹ ›, every button 44 × 44px, only the current page between the first and last, and the count on its own line. The database sends one page at a time (the Ageing, Collections and Bank run reports and the statement too); printing a report or statement first asks for every row, then prints them all, and Excel always has every row. Only the import preview pages in the browser, since the file is not in the database yet. |
| Empty state | Centred `--muted` text with 28px padding, plus a next step where one helps. |

---

## 9. Copy

- Use title case only for page titles and menu items. Everything else is in sentence case.
- Use these exact labels: "Money to collect", "Not yet due", "Overdue", "Needs your attention", "Cheques to bank", "Bounced cheques", "By company", "Follow up first", "Record payment", "New bill", "New customer", "Find a shop", "Apply to bills (oldest first)", "Fully applied", "Cheque not yet cleared", "In hand", "Deposit", "Cleared", "Bounced", "Post-dated".
- Buttons say what happens: "Save bill", "Save payment", "Save customer", "Mark bounced".
- Every save shows a toast naming what was saved.
- Error messages say what to do, and never apologise.
- Keep all UI text in resource files, ready for Sinhala and Tamil later (NFR-10).
