import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '41010000-0000-4000-8000-000000000001'
const clerk = '41010000-0000-4000-8000-000000000002'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
const day = (offset: number) => {
  const date = new Date(today + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}
let db: PGlite

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function value<T>(sql: string, params: unknown[] = []) {
  const { rows } = await db.query<{ v: T }>(sql, params)
  return rows[0].v
}
/** Reads tables directly, as the database owner; the caller's role is then restored. */
async function owned<T>(sql: string, params: unknown[] = []) {
  await db.exec('reset role')
  const { rows } = await db.query<T>(sql, params)
  await db.exec('set role authenticated')
  return rows
}
const importFile = (shops: unknown[], bills: unknown[], cheques: unknown[], file = 'opening.xlsx') =>
  value<{ batch: number; shops: number; bills: number; payments: number; cheques: number }>(
    'select public.import_opening_balances($1, $2, $3, $4) as v', [file, JSON.stringify(shops), JSON.stringify(bills), JSON.stringify(cheques)])
type AuditPage = {
  count: number
  rows: { id: number; user: string | null; entity: string; entityId: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null }[]
  users: { id: string; email: string }[]
}
const audit = (filters: { entity?: string; record?: string; user?: string | null; from?: string | null; to?: string | null; size?: number; offset?: number } = {}) =>
  value<AuditPage>('select public.credit_book_audit_log($1, $2, $3, $4, $5, $6, $7) as v', [
    filters.entity ?? '', filters.record ?? '', filters.user ?? null, filters.from ?? null, filters.to ?? null, filters.size ?? 50, filters.offset ?? 0])

/** Runs as the database owner: for functions the API may not call, used here as a reference. */
async function asOwnerOfDatabase<T>(run: () => Promise<T>) {
  const { rows } = await db.query<{ role: string }>('select current_user as role')
  await db.exec('reset role')
  try { return await run() } finally { await db.exec(`set role ${rows[0].role}`) }
}

describe('audit log screen and opening-balance import (step 10)', () => {
  beforeAll(async () => {
    db = await PGlite.create()
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `)
    for (const path of Object.keys(migrations).sort()) await db.exec(migrations[path])
    await db.exec(`insert into public.companies (id, name, bill_prefix) overriding system value values
      (1, 'Raigam', 'RG'), (2, 'Wijaya Products', 'WP')`)
    await db.query("insert into auth.users values ($1, 'owner@example.com'), ($2, 'clerk@example.com')", [owner, clerk])
    await db.query("insert into public.staff values ($1, 'owner'), ($2, 'clerk')", [owner, clerk])
    await as(owner)
    await db.query("select public.add_bank('Bank of Ceylon')")
  })

  afterAll(async () => { await db?.close() })

  it('imports shops, open bills, opening payments and cheques in one go (FR-47)', async () => {
    await as(owner)
    // A shop already in Credit Book is reused; its new company is added.
    const existing = await value<number>('select public.add_customer($1, $2, $3, $4, $5, $6, $7, $8) as v', ['Lake Road Stores', 'Kandy', '', '', '', [1], 0, 30])
    const result = await importFile(
      [
        { row: 2, name: 'Central Grocers', town: 'Matale', owner: 'Nimal', phone: '0771234567', route: 'North', companies: ['Raigam', 'Wijaya Products'], limit: 50_000_00, days: 45 },
        { row: 3, name: 'lake road stores', town: 'KANDY', companies: ['Wijaya Products'] },
      ],
      [
        { row: 2, shop: 'Central Grocers', town: 'Matale', company: 'Raigam', no: 'RG-1043', date: day(-60), amount: 100_000, paid: 40_000 },
        { row: 3, shop: 'Central Grocers', town: 'Matale', company: 'Wijaya Products', no: 'WP-77', date: day(-10), days: 7, amount: 50_000 },
        { row: 4, shop: 'Lake Road Stores', town: 'Kandy', company: 'Wijaya Products', no: 'WP-78', date: day(-5), amount: 30_000 },
      ],
      [
        { row: 2, shop: 'Central Grocers', town: 'Matale', company: 'Raigam', no: '012345', bank: 'bank of ceylon', branch: 'Matale',
          date: day(-3), received: day(-4), amount: 60_000, status: 'deposited', deposited: day(-2), bills: ['RG-1043'] },
        { row: 3, shop: 'Lake Road Stores', town: 'Kandy', company: 'Wijaya Products', no: '000777', bank: 'Bank of Ceylon',
          date: day(20), amount: 10_000, status: 'in_hand', bills: ['WP-78'] },
      ],
    )
    expect(result).toMatchObject({ shops: 1, bills: 3, payments: 1, cheques: 2 })

    const shops = await owned<{ id: number; shop_name: string; credit_limit: number; credit_period_days: number; import_batch_id: number | null; companies: number[] }>(
      `select c.id, c.shop_name, c.credit_limit, c.credit_period_days, c.import_batch_id,
         array(select company_id from public.customer_companies where customer_id = c.id order by 1) as companies
       from public.customers c order by c.id`)
    expect(shops).toEqual([
      { id: existing, shop_name: 'Lake Road Stores', credit_limit: 0, credit_period_days: 30, import_batch_id: null, companies: [1, 2] },
      { id: expect.any(Number), shop_name: 'Central Grocers', credit_limit: 50_000_00, credit_period_days: 45, import_batch_id: result.batch, companies: [1, 2] },
    ])

    const bills = await owned<{ bill_no: string; due_date: string; balance: number; import_batch_id: number }>(
      `select bill_no, to_char(due_date, 'YYYY-MM-DD') as due_date, public.bill_balance(reference) as balance, import_batch_id
       from public.bills order by bill_no`)
    expect(bills).toEqual([
      // 100,000 less 40,000 paid before go-live and the 60,000 cheque.
      { bill_no: 'RG-1043', due_date: day(-15), balance: 0, import_batch_id: result.batch },
      { bill_no: 'WP-77', due_date: day(-3), balance: 50_000, import_batch_id: result.batch },
      { bill_no: 'WP-78', due_date: day(25), balance: 20_000, import_batch_id: result.batch },
    ])

    const payments = await owned<{ reference: string; state: string; received_on: string | null; import_batch_id: number }>(
      `select reference, state, to_char(received_on, 'YYYY-MM-DD') as received_on, import_batch_id from public.payments order by reference`)
    expect(payments).toEqual([
      { reference: 'OB-000001', state: 'cash', received_on: null, import_batch_id: result.batch },
      { reference: 'RC-000001', state: 'deposited', received_on: day(-4), import_batch_id: result.batch },
      { reference: 'RC-000002', state: 'in_hand', received_on: today, import_batch_id: result.batch },
    ])
    const cheque = await owned<{ deposited_on: string; events: string }>(
      `select to_char(deposited_on, 'YYYY-MM-DD') as deposited_on,
         (select string_agg(coalesce(from_state, '-') || '>' || to_state, ',' order by id) from public.cheque_events e where e.payment_reference = c.payment_reference) as events
       from public.cheques c where payment_reference = 'RC-000001'`)
    expect(cheque).toEqual([{ deposited_on: day(-2), events: '->in_hand,in_hand>deposited' }])

    // The opening payment is named as one, and is not counted as money collected now.
    // payments_json is internal, so it is read as the database owner.
    const [opening] = await owned<{ v: { reference: string; opening: boolean }[] }>("select public.payments_json(array['OB-000001', 'RC-000001']) as v")
    expect(opening.v.map((item) => [item.reference, item.opening])).toEqual([['OB-000001', true], ['RC-000001', false]])
    const collections = await asOwnerOfDatabase(() => value<{ count: number }>('select public.credit_book_collections($1, $2, $3) as v', ['', day(-400), today]))
    expect(collections.count).toBe(2)

    // Every row is logged as an import, with the file name.
    const log = await audit({ entity: 'bills', record: 'RG-1043' })
    expect(log.rows.map((row) => [row.action, row.reason, row.user])).toEqual([['import', 'Opening balances from opening.xlsx', 'owner@example.com']])
  })

  it('saves nothing when any row is wrong, and names the sheet and row (FR-47)', async () => {
    await as(owner)
    const before = await owned<{ n: number }>('select (select count(*) from public.customers)::int + (select count(*) from public.bills)::int as n')
    const attempt = (bills: unknown[], cheques: unknown[] = []) => importFile([{ row: 2, name: 'New Shop', town: 'Galle', companies: ['Raigam'] }], bills, cheques)
    const good = { row: 2, shop: 'New Shop', town: 'Galle', company: 'Raigam', no: 'RG-9', date: day(-1), amount: 1_000 }
    await expect(attempt([good, { ...good, row: 3 }])).rejects.toMatchObject({ code: '22023', message: expect.stringMatching(/^Bills row 3: Printed bill number already exists/) })
    await expect(attempt([{ ...good, paid: 1_000 }])).rejects.toThrow('Bills row 2: Already paid must be less than the bill amount')
    await expect(attempt([{ ...good, company: 'Prima' }])).rejects.toThrow('Bills row 2: Company Prima is not in Settings')
    await expect(attempt([{ ...good, shop: 'Nowhere' }])).rejects.toThrow('Bills row 2: Shop Nowhere in Galle is not in Credit Book')
    await expect(attempt([good], [{ row: 5, shop: 'New Shop', town: 'Galle', company: 'Raigam', no: '123456', bank: 'Sampath', date: today, amount: 500, status: 'in_hand', bills: ['RG-9'] }]))
      .rejects.toThrow('Cheques row 5: Bank Sampath is not in Settings > Banks')
    await expect(attempt([good], [{ row: 6, shop: 'New Shop', town: 'Galle', company: 'Raigam', no: '123456', bank: 'Bank of Ceylon', date: today, amount: 500, status: 'in_hand', bills: ['RG-404'] }]))
      .rejects.toThrow('Cheques row 6: Give the bill numbers this cheque pays')
    await expect(attempt([good], [{ row: 7, shop: 'New Shop', town: 'Galle', company: 'Raigam', no: '123456', bank: 'Bank of Ceylon', date: day(1), amount: 500, status: 'deposited', bills: ['RG-9'] }]))
      .rejects.toThrow('Cheques row 7: The deposit date must be on or after the cheque date')
    await expect(importFile([{ row: 4, name: 'X', town: 'Y', companies: ['Raigam', 'Nope'] }], [], [])).rejects.toThrow('Shops row 4: List the companies')
    await expect(importFile([], [], [])).rejects.toThrow('The file has no rows to import')
    const after = await owned<{ n: number }>('select (select count(*) from public.customers)::int + (select count(*) from public.bills)::int as n')
    expect(after).toEqual(before)

    await as(clerk)
    await expect(importFile([{ row: 2, name: 'Clerk Shop', town: 'Galle', companies: ['Raigam'] }], [], [])).rejects.toMatchObject({ code: '42501' })
  })

  it('finds printed bill numbers already in Credit Book, for the preview (FR-47)', async () => {
    await as(clerk)
    const found = await value<{ company: string; no: string; reference: string; balance: number }[]>('select public.credit_book_bill_numbers($1) as v',
      [JSON.stringify([{ company: 'Raigam', no: 'RG-1043' }, { company: 'Wijaya Products', no: 'RG-1043' }, { company: 'Wijaya Products', no: 'WP-77' }])])
    expect(found.map((item) => [item.company, item.no, item.balance]).sort()).toEqual([['Raigam', 'RG-1043', 0], ['Wijaya Products', 'WP-77', 50_000]])
  })

  it('shows the owner the audit log by record, user and date, newest first (FR-46, NFR-6)', async () => {
    await as(clerk)
    const shop = await value<number>('select public.add_customer($1, $2, $3, $4, $5, $6) as v', ['Hill Top Mart', 'Nuwara Eliya', '', '', '', [1]])
    await expect(audit()).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    const all = await audit()
    expect(all.count).toBeGreaterThan(10)
    expect(all.rows[0].id).toBeGreaterThan(all.rows[1].id)
    expect(all.users).toEqual([{ id: clerk, email: 'clerk@example.com' }, { id: owner, email: 'owner@example.com' }])

    const byClerk = await audit({ user: clerk })
    expect(new Set(byClerk.rows.map((row) => row.user))).toEqual(new Set(['clerk@example.com']))
    expect(byClerk.rows.map((row) => [row.entity, row.entityId, row.action])).toEqual([['customer_companies', String(shop), 'insert'], ['customers', String(shop), 'insert']])

    // A shop by name, a payment by the bill it was put on.
    expect((await audit({ record: 'hill top' })).rows.map((row) => row.entity)).toEqual(['customers'])
    expect((await audit({ entity: 'allocations', record: (await owned<{ r: string }>("select reference as r from public.bills where bill_no = 'RG-1043'"))[0].r })).count).toBe(2)
    // % is matched as typed, not as a wildcard.
    expect((await audit({ record: '%' })).count).toBe(0)

    expect((await audit({ from: today, to: today })).count).toBe(all.count)
    expect((await audit({ to: day(-1) })).count).toBe(0)
    const second = await audit({ size: 2, offset: 2 })
    expect(second.rows.map((row) => row.id)).toEqual(all.rows.slice(2, 4).map((row) => row.id))

    // NFR-6: the log cannot be changed, even by the database owner.
    await db.exec('reset role')
    await expect(db.query('delete from public.audit_log')).rejects.toThrow('The audit log cannot be changed')
  })
})
