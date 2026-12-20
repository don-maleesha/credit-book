# Credit Book database design

The database as of migration `202612140001_audit_import.sql` (audit log screen and opening-balance import). The migrations in `supabase/migrations` are the source of truth; update this page when a migration changes a table.

## Entity relationship diagram

![Credit Book ER diagram](database-erd.png)

The same diagram as Mermaid source (GitHub draws it; edit this, then regenerate the PNG):

```mermaid
erDiagram
    AUTH_USERS ||--o| STAFF_MEMBERS : "has a role"
    COMPANIES ||--o{ CUSTOMER_COMPANIES : "supplies"
    CUSTOMERS ||--|{ CUSTOMER_COMPANIES : "deals with"
    CUSTOMER_COMPANIES ||--o{ BILLS : "billed under"
    BILLS ||--o{ ALLOCATIONS : "paid by"
    BILLS ||--o{ CREDIT_NOTES : "reduced by"
    PAYMENTS ||--o{ ALLOCATIONS : "split across"
    CUSTOMERS ||--o{ PAYMENTS : "paid by"
    COMPANIES ||--o{ PAYMENTS : "paid to"
    PAYMENTS ||--o| CHEQUES : "paid by cheque"
    CHEQUES ||--|{ CHEQUE_EVENTS : "history"
    BANKS ||--o{ CHEQUES : "drawn on"
    CHEQUES |o--o| CHEQUES : "re-deposit of"
    AUTH_USERS ||..o{ PAYMENTS : "recorded_by (no FK)"
    AUTH_USERS ||..o{ AUDIT_LOG : "user_id (no FK)"
    IMPORT_BATCHES |o--o{ CUSTOMERS : "imported"
    IMPORT_BATCHES |o--o{ BILLS : "imported"
    IMPORT_BATCHES |o--o{ PAYMENTS : "imported"

    AUTH_USERS {
        uuid id PK "Supabase Auth user"
        text email UK
        text encrypted_password "bcrypt hash"
    }
    STAFF_MEMBERS {
        uuid user_id PK, FK "auth.users.id, delete refused"
        text role "owner or clerk"
        text username UK "null when signing in with an email"
        text name "shown in the app and audit log"
        bool active "default true, off when someone leaves"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
    }
    COMPANIES {
        int id PK "identity"
        text name UK "not blank"
        text bill_prefix UK "2 to 4 capital letters"
        bool active "default true"
        int sort_order "switcher order, nulls last"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
    }
    CUSTOMERS {
        int id PK "identity"
        text shop_name "unique with town, ignoring case"
        text town
        text owner_name
        text phone
        text route
        int credit_limit "cents, 0 means no limit"
        int credit_period_days "0 to 3650, default 30"
        text blacklist_reason "null when not blacklisted"
        date blacklisted_on
        uuid blacklisted_by
        int_array blacklist_company_ids "empty means all companies"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
        int import_batch_id FK "FR-47 opening import, null otherwise"
    }
    CUSTOMER_COMPANIES {
        int customer_id PK, FK
        int company_id PK, FK
        bool active "false when the company is removed"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
    }
    BILLS {
        text reference PK "BL-000123, never reused"
        text bill_no UK "printed number, unique per company"
        int customer_id FK "with company_id to customer_companies"
        int company_id FK
        text shop "copy of the shop name"
        text company "copy of the company name"
        date bill_date
        date due_date "bill_date plus credit period"
        int amount "cents, more than 0"
        int credit_period_days
        timestamptz cancelled_at "null unless cancelled"
        uuid cancelled_by
        text cancel_reason "required with cancelled_at"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
        int import_batch_id FK "FR-47 opening import, null otherwise"
    }
    CREDIT_NOTES {
        text reference PK "CN-000001"
        text bill_reference FK
        int amount "cents, not more than the bill balance"
        text reason "return or discount"
        date issued_on
        timestamptz cancelled_at "null unless cancelled"
        uuid cancelled_by
        text cancel_reason
        timestamptz created_at
        uuid created_by
    }
    PAYMENTS {
        text reference PK "RC-000123; older ones CASH-1"
        text state "cash, in_hand, deposited, cleared, bounced"
        text method "generated from state: cash or cheque"
        int customer_id FK
        int company_id FK
        int amount "cents; amount less allocations is shop credit"
        date received_on
        timestamptz reversed_at "null unless reversed"
        uuid reversed_by
        text reversal_reason "required with reversed_at"
        timestamptz recorded_at
        uuid recorded_by
        uuid request_id UK "makes retries safe"
        jsonb request_payload
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
        int import_batch_id FK "FR-47 opening import, null otherwise"
    }
    ALLOCATIONS {
        text bill_reference PK, FK
        text payment_reference PK, FK
        int amount "cents, more than 0"
        timestamptz created_at "credit applied later has its own date"
        uuid created_by
        timestamptz updated_at
        uuid updated_by
    }
    CHEQUES {
        text payment_reference PK, FK "one per cheque payment"
        text cheque_no "digits as text, length from app_settings"
        int bank_id FK
        text branch "optional"
        date cheque_date "later date means post-dated"
        date deposited_on
        uuid deposited_by
        date cleared_on
        uuid cleared_by
        date bounced_on
        uuid bounced_by
        text bounce_reason
        text redeposit_of FK "the returned cheque it presents again"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
    }
    CHEQUE_EVENTS {
        bigint id PK "identity"
        text payment_reference FK
        text from_state "null for the first event"
        text to_state
        date on_date
        text reason "bounce or undo reason"
        bigint undoes FK "the event an owner undid"
        timestamptz created_at
        uuid created_by
    }
    BANKS {
        int id PK "identity"
        text name UK "ignoring case"
        bool active "inactive banks are hidden from the form"
        timestamptz created_at
        uuid created_by
        timestamptz updated_at
        uuid updated_by
    }
    APP_SETTINGS {
        text key PK "cheque_number_length"
        jsonb value "6"
        timestamptz updated_at
        uuid updated_by
    }
    AUDIT_LOG {
        bigint id PK "append only"
        timestamptz at
        uuid user_id
        text entity "table name"
        text entity_id "for example RC-000123"
        text action "insert, update, reverse, cheque bounced, undo cheque bounced"
        jsonb before "null on insert"
        jsonb after
        text reason
    }
    IMPORT_BATCHES {
        int id PK "identity"
        text file_name "the uploaded file"
        int shops "counts saved"
        int bills
        int payments "opening payments OB-"
        int cheques
        timestamptz created_at
        uuid created_by
    }
```

## How to read it

- **Customers and companies are many-to-many.** A shop deals with one or more companies, and a company supplies many shops. `customer_companies` is the link table; every shop needs at least one link.
- **A bill belongs to a link, not just a shop.** `bills (customer_id, company_id)` points at `customer_companies`, so a bill can only be raised for a company the shop deals with.
- **Payments and bills are many-to-many too.** One payment can pay several bills, and one bill can be paid in several instalments. `allocations` records how much of each payment went to each bill.
- **A payment belongs to one shop and one company** (SRS open question 8). What it does not apply to bills is the shop's credit with that company.
- **A cheque is a payment with a `cheques` row.** Its status is `payments.state`; every change is a `cheque_events` row, including the owner's undo.
- **Staff sits on top of Supabase Auth.** `auth.users` holds the login (email and password hash); `public.staff_members` holds their username, name, role and whether they are active. A username signs in through a hidden email, `<username>@users.creditbook.invalid`. `public.staff` is a view of the active people only, and every function checks it, so a deactivated person (or a login with no staff row) can read and change nothing. People are deactivated, never deleted.

## Design rules

1. **Balances are calculated, never stored.** A bill's balance is its amount less the allocations from payments that are still active (not bounced, not reversed) less its active credit notes; a cancelled bill owes nothing (`bill_balance()`, BR-1). Shop credit is calculated the same way (`shop_credit()`). Status (Cancelled, Paid, Overdue, Partly paid, Pending) is worked out from the balance and the due date (`bill_balance_of()` and `bill_status_of()`, used by the `bill_state` view for every bill at once). There is no balance or status column to fall out of step.
2. **Money is integer cents.** `Rs 12,500.00` is stored as `1250000`. No floating-point rounding.
3. **Nothing is hard-deleted.** Removing a company from a shop sets `customer_companies.active = false`; a bank is switched off the same way. A payment is reversed, a bill cancelled and a credit note cancelled with a reason; all stay visible.
4. **The app never touches tables directly.** Row level security is on and table access is revoked. Every read and write goes through a `security definer` function that checks the caller's role first:

   | Function | Who | What |
   |---|---|---|
   | `credit_book_catalog()` | staff | companies, shops, active banks, cheque number length, the next BL- reference and the caller's role |
   | `credit_book_summary()` | staff | dashboard and menu badges, one row per company: owed, overdue, collected this month, cheques waiting, ready to bank and returned, five most overdue bills |
   | `credit_book_bill_list(...)` | staff | one page of bills (newest first) with balance and status, and the count for each status tab; company, status, search, route and date filters |
   | `credit_book_bill(text)` | staff | one bill with its payments, credit notes and corrections |
   | `credit_book_customer(int)` | staff | one shop's bills, payments, credit notes and corrections, in every company |
   | `credit_book_customer_list(...)` | staff | one page of shops, most owed first, with owed, overdue, owed to every company and oldest overdue bill |
   | `credit_book_ageing(text)` | staff | what each shop owes by days past due. The app now uses `credit_book_ageing_page`; kept for existing callers |
   | `credit_book_ageing_page(text, int, int)` | staff | FR-41: one page of the ageing report, most money 31+ days late first, then most owed, with the bucket totals for every shop |
   | `credit_book_statement(int, text, date, date, int, int)` | staff | FR-40: one page of a shop's statement lines in a date range with the running balance, plus the balance brought forward, the closing balance and whether it counts an uncleared cheque |
   | `credit_book_cheque_list(...)` | staff | one page of cheques in a tab, with the count for each tab and the amount in view; a returned cheque names the payment that presented it again |
   | `credit_book_cheque_lookup(text, text)` | staff | BR-7: earlier payments with the same cheque number and bank |
   | `credit_book_collections(text, date, date, int)` | staff | FR-41: payments received in a date range, totalled by company and method (reversed payments and returned cheques not counted), and the first rows of the list |
   | `credit_book_collections_page(text, date, date, int, int)` | staff | FR-41: as `credit_book_collections` (still kept), with one page of the list at a given offset |
   | `credit_book_bank_run(text, date)` | staff | FR-42: cheques in hand, not reversed, dated up to the given day, earliest first. The app now uses `credit_book_bank_run_page`; kept for existing callers |
   | `credit_book_bank_run_page(text, date, int, int)` | staff | FR-42: one page of the bank run list, with the count and amount of every cheque on it |
   | `credit_book_audit_log(...)` | owner | FR-46: one page of the audit log, newest first, by kind of record, record (reference, printed bill number or shop name), user and date, with the staff list for the user filter |
   | `credit_book_bill_numbers(jsonb)` | staff | FR-47: which printed bill numbers are already in Credit Book, for the import preview |
   | `import_opening_balances(text, jsonb, jsonb, jsonb)` | owner | FR-47: shops, open bills, opening payments (OB-, no received date) and uncleared cheques from the template, in one transaction; an error names the sheet and row |
   | `credit_book_dashboard()` | staff | every bill and payment at once. No longer used by the app (too slow with years of data); kept for existing callers and tests |
   | `add_customer(...)` | staff; credit terms owner only | new shop and its company links |
   | `update_customer(...)` | staff; credit terms owner only | edit a shop; refuses to remove a company with open bills |
   | `set_customer_blacklist(...)`, `clear_customer_blacklist(...)` | owner | FR-32 reminder |
   | `add_bill(...)` | staff | new bill with the next BL- number |
   | `correct_bill(...)` | owner | FR-17: printed number, date, amount, credit period, with a reason; not below what is paid |
   | `cancel_bill(text, text)` | owner | FR-17: with a reason, once its payments are reversed and credit notes cancelled |
   | `restore_bill(text, text)` | owner | undoes a cancel made by mistake, with a reason, while the company is active and the shop still deals with it. The restore is an audit-log row (action `restore`) that keeps the cancel it undid, so the bill page and statement show both, and the bill keeps its printed number |
   | `add_credit_note(...)` | staff | FR-33: CN- reference, up to the bill's balance |
   | `cancel_credit_note(text, text)` | owner | BR-6: with a reason |
   | `record_payment(...)` | staff | cash or cheque payment, RC- receipt, oldest bill first, rest kept as shop credit, one transaction |
   | `apply_shop_credit(int, int)` | staff | FR-34: applies a shop's credit with a company to its open bills |
   | `reverse_payment(text, text)` | owner | FR-35: reverses a payment with a reason; its bills reopen |
   | `set_cheque_status(text, text, text)` | staff | In hand to Deposited (not before the cheque date), then Cleared or Bounced (with a reason) |
   | `undo_cheque_status(text, text)` | owner | FR-37: undoes the last status change with a reason |
   | `credit_book_banks()`, `add_bank(text)`, `update_bank(int, text)`, `set_bank_active(int, bool)` | owner | Settings > Banks |
   | `record_cash_payment(...)` | staff | the first cash-only version, kept for existing callers; the app uses `record_payment` |
   | `credit_book_companies()` | owner | every company, inactive included, with shop and open-bill counts |
   | `add_company(...)`, `update_company(...)` | owner | FR-31; a rename also refreshes the name copied onto bills |
   | `set_company_order(int[])` | owner | order in the company switcher |
   | `set_company_active(int, bool)` | owner | deactivate only with no open bills; reactivate any time |
   | `bill_balance(text)`, `shop_credit(int, int)`, `allocate_payment(text, text[])` | internal | used by the functions above |
   | `bill_state` (view), `bill_balance_of(...)`, `bill_status_of(...)`, `bill_rows_json(text[])`, `payments_json(text[])`, `bill_slice_json(text[], text[])` | internal | BR-1 for many bills at once, and the JSON shapes the screen functions share |

5. **Uniqueness the SRS asks for is enforced in the database:** shop name plus town (ignoring case), printed bill number per company, company name and bill prefix.
6. **Dates use Sri Lanka time.** "Today" is `(now() at time zone 'Asia/Colombo')::date`. Overdue status is worked out each time it is asked for, so the daily 00:05 job in BR-1 is not needed: the dashboard and menu badges ask again every 5 minutes and when the user comes back to the app, which also moves them on to a new day.
7. **Every change is logged (FR-45).** Triggers on companies, customers, customer_companies, bills, credit_notes, payments, allocations, cheques, banks, app_settings and import_batches write a row to `audit_log` with the user, the row before and after, and the action and reason the function set. The owner reads it through `credit_book_audit_log` (FR-46); nobody can change it, and a trigger refuses any update or delete.
9. **Opening balances (FR-47).** `import_opening_balances` sets `credit_book.import_batch` for its transaction, so every shop, bill and payment it adds carries `import_batch_id` from the start (the column default reads it). What a shop paid on a bill before Credit Book is an opening payment, `OB-000123`, with no `received_on`, so Collections and "collected this month" leave it out.
8. **Change the schema only with a new migration file.** Never edit a migration that has been applied anywhere else.

## Known leftovers

- `bills.shop` and `bills.company` are text copies kept from the first version, before shops and companies had their own tables. New code should use `customer_id` and `company_id`.
- Payments recorded before `202612090001` were given their shop, company and amount from their allocations. `amount` stays nullable for such rows; every new payment has one.
- Receipts from `record_cash_payment` are numbered `CASH-n`; `record_payment` uses `RC-000123`.
- `created_by` and `updated_by` hold user ids without a foreign key, so they keep their value even if a user is removed.

## Planned tables

A proposal from the SRS (section 5 and BR-1 to BR-7) for what is not built yet. Payments, cheques, banks, settings, the audit log, credit notes, bill cancellation, import batches and user management are built (see above). Each step's migration may refine names and columns; this page is updated when it lands.

| Step | Table or columns | Purpose | SRS |
|---|---|---|---|
| later | `cheques.bank_charge` | Optional bank charge on a bounced cheque, added to the shop's balance (priority C). | FR-36 |


## Speed with 100,000 bills (NFR-1)

Measured on 9 Dec 2026 in a throwaway PostgreSQL 17 container (never the shared or local database): 1,000 shops, 4 companies, 100,000 bills over five years, 97,000 payments, 12,000 cheques.

Since `202612110001` each screen asks only for what it shows. The app loads the catalog once, then each screen calls its own function; lists come a page at a time: 10 rows by default, up to 100 as the user chooses.

| Call | Time | Size | Screen |
|---|---|---|---|
| `credit_book_catalog()` | 40 ms | 190 KB | loaded once: companies, shops, banks |
| `credit_book_summary()` | 0.47 s | 6 KB | dashboard and menu badges |
| `credit_book_bill_list()` | 0.24 to 0.8 s | 16 KB | Bills; slowest when searching by shop name |
| `credit_book_bill(text)` | 10 ms | 1 KB | one bill |
| `credit_book_customer(int)` | 19 ms | 58 KB | one shop, its statement, and the payment and bill forms |
| `credit_book_customer_list()` | 0.3 to 0.45 s | 4 KB | Customers |
| `credit_book_ageing()` | 0.3 s | 3 KB | Ageing report |
| `credit_book_ageing_page()` | 0.3 s | 1 KB a page | Ageing report, a page at a time (11 Dec 2026); 0.26 s for every row when printing |
| `credit_book_collections_page()` | 6 ms for a month, 0.21 s for five years | 3 KB a page | Collections report |
| `credit_book_bank_run_page()` | 3 ms | 3 KB a page | Bank run list |
| `credit_book_statement()` | 8 to 18 ms; 13 ms for every line when printing | 3 KB a page | a shop's statement |
| `credit_book_cheque_list()` | 50 to 60 ms | up to 23 KB | Cheques |
| `credit_book_cheque_lookup(...)` | 3 ms | 0.5 KB | duplicate-cheque check |
| `record_payment`, `add_credit_note`, `correct_bill` | 5 to 120 ms | | saving |
| `credit_book_companies()` | 0.3 s | | Settings > Companies (rewritten in `202612100001`; was 5.7 s) |
| `credit_book_dashboard()` | 8.7 to 9.4 s | 55 MB | no longer used by the app |

The functions that cover every bill (summary, bill list, shop list, ageing) work out all balances in one pass with the `bill_state` view (0.3 s for 100,000 bills). Working them out one bill at a time took 1.4 s. A page of bills, one bill or one shop adds up only its own allocations.
