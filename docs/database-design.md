# Credit Book database design

The database as of migration `202612080002_companies_customers.sql` (step 4). The migrations in `supabase/migrations` are the source of truth; update this page when a migration changes a table.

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
   | `bill_balance(text)` | internal | used by the functions above |

5. **Uniqueness the SRS asks for is enforced in the database:** shop name plus town (ignoring case), printed bill number per company, company name and bill prefix.
6. **Dates use Sri Lanka time.** "Today" is `(now() at time zone 'Asia/Colombo')::date`.
7. **Change the schema only with a new migration file.** Never edit a migration that has been applied anywhere else.

## Known leftovers

- `bills.shop` and `bills.company` are text copies kept from the first version, before shops and companies had their own tables. New code should use `customer_id` and `company_id`.
- `payments` has no customer, company or amount column yet; they are derived from its allocations. Step 6 adds them, with RC- receipt numbers.
- `created_by` and `updated_by` hold user ids without a foreign key, so they keep their value even if a user is removed.

## Planned tables

| Step | Table | Purpose |
|---|---|---|
| 5 | `credit_notes`, bill cancel and correction columns | reduce a bill's balance; cancel or correct with a reason (BR-6) |
| 6 | payment columns, receipt sequence | RC- receipts, shop credit, reversal |
| 7 | `cheques`, `cheque_events` | cheque number, bank, dates and each status change (BR-3, BR-7) |
| 10 | `audit_log` | every create, edit, cancel, reversal and status change (FR-45) |
| last | `profiles` (or more `staff` columns) | name, active flag, user management screen |
