# Credit Book database design

The database as of migration `202612090001_payments_cheques.sql` (payments, cheques, banks and the audit log). The migrations in `supabase/migrations` are the source of truth; update this page when a migration changes a table.

## Entity relationship diagram

![Credit Book ER diagram](database-erd.png)

The same diagram as Mermaid source (GitHub draws it; edit this, then regenerate the PNG):

```mermaid
erDiagram
    AUTH_USERS ||--o| STAFF : "has a role"
    COMPANIES ||--o{ CUSTOMER_COMPANIES : "supplies"
    CUSTOMERS ||--|{ CUSTOMER_COMPANIES : "deals with"
    CUSTOMER_COMPANIES ||--o{ BILLS : "billed under"
    BILLS ||--o{ ALLOCATIONS : "paid by"
    PAYMENTS ||--o{ ALLOCATIONS : "split across"
    CUSTOMERS ||--o{ PAYMENTS : "paid by"
    COMPANIES ||--o{ PAYMENTS : "paid to"
    PAYMENTS ||--o| CHEQUES : "paid by cheque"
    CHEQUES ||--|{ CHEQUE_EVENTS : "history"
    BANKS ||--o{ CHEQUES : "drawn on"
    CHEQUES |o--o| CHEQUES : "re-deposit of"
    AUTH_USERS ||..o{ PAYMENTS : "recorded_by (no FK)"
    AUTH_USERS ||..o{ AUDIT_LOG : "user_id (no FK)"

    AUTH_USERS {
        uuid id PK "Supabase Auth user"
        text email UK
        text encrypted_password "bcrypt hash"
    }
    STAFF {
        uuid user_id PK, FK "auth.users.id, cascade delete"
        text role "owner or clerk"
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
```

## How to read it

- **Customers and companies are many-to-many.** A shop deals with one or more companies, and a company supplies many shops. `customer_companies` is the link table; every shop needs at least one link.
- **A bill belongs to a link, not just a shop.** `bills (customer_id, company_id)` points at `customer_companies`, so a bill can only be raised for a company the shop deals with.
- **Payments and bills are many-to-many too.** One payment can pay several bills, and one bill can be paid in several instalments. `allocations` records how much of each payment went to each bill.
- **A payment belongs to one shop and one company** (SRS open question 8). What it does not apply to bills is the shop's credit with that company.
- **A cheque is a payment with a `cheques` row.** Its status is `payments.state`; every change is a `cheque_events` row, including the owner's undo.
- **Staff sits on top of Supabase Auth.** `auth.users` holds the login (email and password hash); `public.staff` says whether that user is an owner or a clerk. A user without a staff row can sign in but cannot read or change anything.

## Design rules

1. **Balances are calculated, never stored.** A bill's balance is its amount less the allocations from payments that are still active: not bounced and not reversed (`bill_balance()`, BR-1). Shop credit is calculated the same way (`shop_credit()`). Status (Pending, Partly paid, Overdue, Paid) is worked out from the balance and the due date. There is no balance or status column to fall out of step.
2. **Money is integer cents.** `Rs 12,500.00` is stored as `1250000`. No floating-point rounding.
3. **Nothing is hard-deleted.** Removing a company from a shop sets `customer_companies.active = false`; a bank is switched off the same way. A payment is reversed with a reason (`reversed_at`) and stays visible; bills will be cancelled with a reason in step 5.
4. **The app never touches tables directly.** Row level security is on and table access is revoked. Every read and write goes through a `security definer` function that checks the caller's role first:

   | Function | Who | What |
   |---|---|---|
   | `credit_book_catalog()` | staff | companies, shops, active banks, cheque number length and the caller's role |
   | `credit_book_dashboard()` | staff | bills, allocations, and every payment with its cheque and reversal |
   | `add_customer(...)` | staff; credit terms owner only | new shop and its company links |
   | `update_customer(...)` | staff; credit terms owner only | edit a shop; refuses to remove a company with open bills |
   | `set_customer_blacklist(...)`, `clear_customer_blacklist(...)` | owner | FR-32 reminder |
   | `add_bill(...)` | staff | new bill with the next BL- number |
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

5. **Uniqueness the SRS asks for is enforced in the database:** shop name plus town (ignoring case), printed bill number per company, company name and bill prefix.
6. **Dates use Sri Lanka time.** "Today" is `(now() at time zone 'Asia/Colombo')::date`.
7. **Every change is logged (FR-45).** Triggers on companies, customers, customer_companies, bills, payments, allocations, cheques, banks and app_settings write a row to `audit_log` with the user, the row before and after, and the action and reason the function set. The app cannot read or change the log; a trigger refuses any update or delete.
8. **Change the schema only with a new migration file.** Never edit a migration that has been applied anywhere else.

## Known leftovers

- `bills.shop` and `bills.company` are text copies kept from the first version, before shops and companies had their own tables. New code should use `customer_id` and `company_id`.
- Payments recorded before `202612090001` were given their shop, company and amount from their allocations. `amount` stays nullable for such rows; every new payment has one.
- Receipts from `record_cash_payment` are numbered `CASH-n`; `record_payment` uses `RC-000123`.
- `created_by` and `updated_by` hold user ids without a foreign key, so they keep their value even if a user is removed.

## Planned tables

A proposal from the SRS (section 5 and BR-1 to BR-7) for what is not built yet. Payments, cheques, banks, settings and the audit log are built (see above). Each step's migration may refine names and columns; this page is updated when it lands.

![Credit Book planned tables](database-erd-planned.png)

```mermaid
erDiagram
    BILLS ||--o{ CREDIT_NOTES : "reduced by"
    IMPORT_BATCHES ||--o{ BILLS : "opening balance"
    AUTH_USERS ||--o| STAFF : "has a role"

    CREDIT_NOTES {
        text reference PK "step 5, CN-000001"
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
    BILLS {
        text reference PK "existing"
        text bill_no UK "existing; owner corrects with a reason"
        timestamptz cancelled_at "step 5"
        uuid cancelled_by "step 5"
        text cancel_reason "step 5, required"
        int import_batch_id FK "step 10, opening balances"
        timestamptz created_at "step 5"
        uuid created_by "step 5"
        timestamptz updated_at "step 5"
        uuid updated_by "step 5"
    }
    IMPORT_BATCHES {
        int id PK "step 10"
        text file_name
        int row_count
        timestamptz created_at
        uuid created_by
    }
    STAFF {
        uuid user_id PK, FK "existing"
        text role "existing"
        text name "last step"
        bool active "last step, deactivate instead of delete"
        timestamptz created_at "last step"
        uuid created_by "last step"
    }
```

| Step | Table or columns | Purpose | SRS |
|---|---|---|---|
| 5 | `credit_notes` | Reduce a bill for returns or discounts, with a reason. Never more than the bill's balance. Shown as a credit line on the statement. | FR-33, BR-1 |
| 5 | `bills` cancel and audit columns | Cancel a bill with a reason (only once its payments are reversed); correct the printed number with a reason. Plus indexes for the bill lists and the 100,000-bill speed test. | FR-17, BR-5, BR-6, NFR-1 |
| later | `cheques.bank_charge` | Optional bank charge on a bounced cheque, added to the shop's balance (priority C). | FR-36 |
| 10 | `import_batches` | One row per opening-balance spreadsheet import, so imported bills can be traced back. | FR-47 |
| last | `staff` columns | Name and active flag for user management. | FR-28, FR-29 |

How the balance rule changes with credit notes: a bill's balance becomes amount less active allocations less credit notes (BR-1). It stays calculated, never stored.
