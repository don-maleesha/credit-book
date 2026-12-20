import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

let db: PGlite
const list = async (sql: string) => (await db.query<{ name: string }>(sql)).rows.map((row) => row.name)

// Every function a signed-in person may run. A new function must be added here on purpose; one that
// forgot "revoke all ... from public" shows up as a failure. Each checks the caller's role itself.
const forStaff = [
  'add_bank', 'add_bill', 'add_company', 'add_credit_note', 'add_customer', 'add_user', 'apply_shop_credit', 'cancel_bill',
  'cancel_credit_note', 'clear_customer_blacklist', 'correct_bill',
  'credit_book_ageing_page', 'credit_book_audit_log', 'credit_book_bank_run_page', 'credit_book_banks', 'credit_book_bill', 'credit_book_bill_list',
  'credit_book_bill_numbers', 'credit_book_catalog', 'credit_book_cheque_list', 'credit_book_cheque_lookup', 'credit_book_collections_page',
  'credit_book_companies', 'credit_book_customer', 'credit_book_customer_list', 'credit_book_statement', 'credit_book_summary', 'credit_book_users',
  'import_opening_balances', 'record_password_change', 'record_payment', 'restore_bill', 'reverse_payment', 'set_bank_active',
  'set_cheque_status', 'set_company_active', 'set_company_order', 'set_customer_blacklist', 'set_user_active', 'undo_cheque_status',
  'update_bank', 'update_company', 'update_customer', 'update_user',
].sort()
// No longer called by the app, which uses the paged versions; the tests use them as the database owner.
const retired = ['credit_book_ageing', 'credit_book_bank_run', 'credit_book_collections', 'credit_book_dashboard', 'record_cash_payment']

describe('nothing is open to the API by accident', () => {
  beforeAll(async () => {
    db = await PGlite.create()
    // As on Supabase: the API roles get rights on everything new, unless a migration takes them away.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      alter default privileges in schema public grant all on sequences to anon, authenticated;
      alter default privileges in schema public grant all on functions to anon, authenticated;
    `)
    for (const path of Object.keys(migrations).sort()) await db.exec(migrations[path])
  })

  afterAll(async () => { await db?.close() })

  it('no table, view or counter can be read or changed directly', async () => {
    expect(await list(`select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'S')
        and exists (select 1 from unnest(array['anon', 'authenticated']) r(role)
          where case when c.relkind = 'S' then has_sequence_privilege(r.role, c.oid, 'usage') or has_sequence_privilege(r.role, c.oid, 'update')
            else has_table_privilege(r.role, c.oid, 'select, insert, update, delete') end)`)).toEqual([])
  })

  it('someone not signed in can run no function', async () => {
    expect(await list(`select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`)).toEqual([])
  })

  it('a signed-in person can run only the functions the app calls', async () => {
    expect(await list(`select distinct p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)).toEqual(forStaff)
  })

  it('the retired functions are still there for the tests, but closed to everyone else', async () => {
    expect(await list(`select distinct p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any($$${'{'}${retired.join(',')}${'}'}$$::text[]) order by 1`)).toEqual(retired)
    // Asked of the permission itself: a call would be refused anyway here, because no one is staff.
    expect(await list(`select distinct p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any($$${'{'}${retired.join(',')}${'}'}$$::text[])
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`)).toEqual([])
  })

  // Postgres itself lets everyone run a new function, whatever the defaults say, so for functions the
  // list above is the safety net.
  it('a table added later starts closed', async () => {
    await db.exec('create table public.later (id integer generated always as identity)')
    expect(await list(`select 'later' as name where has_table_privilege('anon', 'public.later', 'select')
      or has_table_privilege('authenticated', 'public.later', 'select, insert, update, delete')
      or has_sequence_privilege('anon', 'public.later_id_seq', 'usage') or has_sequence_privilege('authenticated', 'public.later_id_seq', 'usage')`)).toEqual([])
  })
})
