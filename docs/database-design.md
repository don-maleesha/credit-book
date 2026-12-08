# Credit Book database design

The database as of migration `202612080003_company_settings.sql` (step 4 and Settings > Companies). The migrations in `supabase/migrations` are the source of truth; update this page when a migration changes a table.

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
    PAYMENTS ||--|{ ALLOCATIONS : "split across"
    AUTH_USERS ||..o{ PAYMENTS : "recorded_by (no FK)"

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
        text reference PK "CASH-1 today, RC-000123 from step 6"
        text state "cash, in_hand, deposited, cleared, bounced"
        date received_on
        timestamptz recorded_at
        uuid recorded_by
        uuid request_id UK "makes retries safe"
        jsonb request_payload
    }
    ALLOCATIONS {
        text bill_reference PK, FK
        text payment_reference PK, FK
        int amount "cents, more than 0"
    }
```

## How to read it

- **Customers and companies are many-to-many.** A shop deals with one or more companies, and a company supplies many shops. `customer_companies` is the link table; every shop needs at least one link.
- **A bill belongs to a link, not just a shop.** `bills (customer_id, company_id)` points at `customer_companies`, so a bill can only be raised for a company the shop deals with.
- **Payments and bills are many-to-many too.** One payment can pay several bills, and one bill can be paid in several instalments. `allocations` records how much of each payment went to each bill.
- **Staff sits on top of Supabase Auth.** `auth.users` holds the login (email and password hash); `public.staff` says whether that user is an owner or a clerk. A user without a staff row can sign in but cannot read or change anything.

## Design rules

1. **Balances are calculated, never stored.** A bill's balance is its amount less the allocations from payments that have not bounced (`bill_balance()`). Status (Pending, Partly paid, Overdue, Paid) is worked out from the balance and the due date. There is no balance or status column to fall out of step.
2. **Money is integer cents.** `Rs 12,500.00` is stored as `1250000`. No floating-point rounding.
3. **Nothing is hard-deleted.** Removing a company from a shop sets `customer_companies.active = false`. Bills will be cancelled with a reason (step 5) and payments reversed with a reason (step 6), and both stay visible.
4. **The app never touches tables directly.** Row level security is on and table access is revoked. Every read and write goes through a `security definer` function that checks the caller's role first:

   | Function | Who | What |
   |---|---|---|
   | `credit_book_catalog()` | staff | companies, shops and the caller's role |
   | `credit_book_dashboard()` | staff | bills and allocations with payment dates |
   | `add_customer(...)` | staff; credit terms owner only | new shop and its company links |
   | `update_customer(...)` | staff; credit terms owner only | edit a shop; refuses to remove a company with open bills |
   | `set_customer_blacklist(...)`, `clear_customer_blacklist(...)` | owner | FR-32 reminder |
   | `add_bill(...)` | staff | new bill with the next BL- number |
   | `record_cash_payment(...)` | staff | payment and its allocations, oldest bill first, in one transaction |
   | `credit_book_companies()` | owner | every company, inactive included, with shop and open-bill counts |
   | `add_company(...)`, `update_company(...)` | owner | FR-31; a rename also refreshes the name copied onto bills |
   | `set_company_order(int[])` | owner | order in the company switcher |
   | `set_company_active(int, bool)` | owner | deactivate only with no open bills; reactivate any time |
   | `bill_balance(text)` | internal | used by the functions above |

5. **Uniqueness the SRS asks for is enforced in the database:** shop name plus town (ignoring case), printed bill number per company, company name and bill prefix.
6. **Dates use Sri Lanka time.** "Today" is `(now() at time zone 'Asia/Colombo')::date`.
7. **Change the schema only with a new migration file.** Never edit a migration that has been applied anywhere else.

## Known leftovers

- `bills.shop` and `bills.company` are text copies kept from the first version, before shops and companies had their own tables. New code should use `customer_id` and `company_id`.
- `payments` has no customer, company or amount column yet; they are derived from its allocations. Step 6 adds them, with RC- receipt numbers.
- `created_by` and `updated_by` hold user ids without a foreign key, so they keep their value even if a user is removed.

## Planned tables

A proposal from the SRS (section 5 and BR-1 to BR-7). Each step's migration may refine names and columns; this page is updated when it lands.

![Credit Book planned tables](database-erd-planned.png)

```mermaid
erDiagram
    BILLS ||--o{ CREDIT_NOTES : "reduced by"
    BILLS ||--o{ ALLOCATIONS : "paid by"
    PAYMENTS ||--o{ ALLOCATIONS : "split across"
    PAYMENTS ||--o| CHEQUES : "paid by cheque"
    CHEQUES ||--|{ CHEQUE_EVENTS : "history"
    BANKS ||--o{ CHEQUES : "drawn on"
    CHEQUES |o--o| CHEQUES : "re-deposit of"
    CUSTOMER_COMPANIES ||--o{ PAYMENTS : "paid under"
    IMPORT_BATCHES ||--o{ BILLS : "opening balance"
    AUTH_USERS ||--o| STAFF : "has a role"
    AUTH_USERS ||..o{ AUDIT_LOG : "user_id (no FK)"

    AUDIT_LOG {
        bigint id PK "step 5, append only"
        timestamptz at "when"
        uuid user_id "who"
        text entity "bill, payment, cheque, customer, company"
        text entity_id "for example BL-000123"
        text action "create, edit, cancel, reverse, status"
        jsonb before "null on create"
        jsonb after
        text reason "required for edit, cancel, reverse, undo"
    }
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
    PAYMENTS {
        text reference PK "existing; RC-000123 from step 6"
        int customer_id FK "step 6"
        int company_id FK "step 6"
        text method "step 6, cash or cheque"
        int amount "step 6, cents; amount less allocations is shop credit"
        date received_on "existing"
        timestamptz reversed_at "step 6"
        uuid reversed_by "step 6"
        text reversal_reason "step 6, required"
    }
    ALLOCATIONS {
        text bill_reference PK, FK "existing"
        text payment_reference PK, FK "existing"
        int amount "existing"
        timestamptz created_at "step 6, shop credit applied later"
        uuid created_by "step 6"
    }
    CHEQUES {
        text payment_reference PK, FK "step 7, one per cheque payment"
        text cheque_no "exactly 6 digits, as text"
        int bank_id FK
        text branch "optional"
        date cheque_date
        text status "in_hand, deposited, cleared, bounced"
        date deposited_on
        date cleared_on
        date bounced_on
        text bounce_reason
        int bank_charge "cents, optional debit to the shop"
        text redeposit_of FK "the returned cheque it replaces"
    }
    CHEQUE_EVENTS {
        bigint id PK "step 7"
        text payment_reference FK
        text from_status "null for the first event"
        text to_status
        date on_date
        text reason "bounce or undo reason"
        bool undo "true when the owner undid the last step"
        timestamptz created_at
        uuid created_by
    }
    BANKS {
        int id PK "step 7"
        text name UK
        bool active
        int sort_order
    }
    APP_SETTINGS {
        text key PK "step 7, for example cheque_number_length"
        jsonb value
        timestamptz updated_at
        uuid updated_by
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
| 5 | `audit_log` | Append-only record of every create, edit, cancel, reversal and status change, with before and after values and the reason. Built here, not in step 10, because bill corrections need it; step 10 adds the screen to view it. | FR-45, NFR-6, BR-6 |
| 5 | `credit_notes` | Reduce a bill for returns or discounts, with a reason. Never more than the bill's balance. Shown as a credit line on the statement. | FR-33, BR-1 |
| 5 | `bills` cancel and audit columns | Cancel a bill with a reason (only once its payments are reversed); correct the printed number with a reason. Plus indexes for the bill lists and the 100,000-bill speed test. | FR-17, BR-5, BR-6, NFR-1 |
| 6 | `payments` columns | RC- receipt numbers, shop and company on the payment itself, cash or cheque, amount, and reversal with a reason. Amount not allocated is the shop's credit. | FR-18, FR-22, FR-34, FR-35, BR-2 |
| 6 | `allocations` dates | When shop credit is applied to a later bill, the new allocation records when and by whom. | FR-34 |
| 7 | `cheques` | One row per cheque payment: number, bank, branch, cheque date, current status and its dates, bounce reason, bank charge, and a link to the returned cheque it replaces. | FR-19, FR-23 to FR-26, FR-36, BR-3, BR-7 |
| 7 | `cheque_events` | Every status change with date, user and reason, including the owner's undo. | FR-25, FR-37 |
| 7 | `banks`, `app_settings` | The bank list for the cheque form, and settings such as the cheque number length (6). | FR-19, BR-7 |
| 10 | `import_batches` | One row per opening-balance spreadsheet import, so imported bills can be traced back. | FR-47 |
| last | `staff` columns | Name and active flag for user management. | FR-28, FR-29 |

How the balance rule changes as these arrive: a bill's balance becomes amount less active allocations less credit notes, where allocations from a reversed payment or a bounced cheque are not active (BR-1). It stays calculated, never stored.
