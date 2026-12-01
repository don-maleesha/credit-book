import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { demoAllocations, demoBills, demoDate } from './demo'
import { summarize } from './ledger'
import type { Snapshot } from './supabase'

const migrations = import.meta.glob('../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const staff = '40290000-0000-4000-8000-000000000001'
const outsider = '40290000-0000-4000-8000-000000000002'
const request = '40290000-0000-4000-8000-000000000003'
const record = 'select public.record_cash_payment($1, $2, $3, $4, $5, $6) as receipt'
const input = [request, 'Lake Road Stores', 'Raigam', ['RG-1048', 'RG-1043'], 1_100_000, demoDate]
let db: PGlite

describe('cash payments against PostgreSQL demo records', () => {
  beforeAll(async () => {
    db = await PGlite.create()
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `)
    for (const path of Object.keys(migrations).sort()) await db.exec(migrations[path])
    await db.query('insert into auth.users values ($1), ($2)', [staff, outsider])
    await db.query("insert into public.staff values ($1, 'clerk')", [staff])
    for (const bill of demoBills) {
      await db.query('insert into public.bills (reference, shop, company, bill_date, due_date, amount) values ($1, $2, $3, $4, $5, $6)',
        [bill.reference, bill.shop, bill.company, bill.billDate, bill.dueDate, bill.amount])
    }
  })

  beforeEach(async () => {
    await db.exec('reset role; truncate public.allocations, public.payments;')
    for (const [index, allocation] of demoAllocations.entries()) {
      const reference = `OPENING-${index + 1}`
      await db.query('insert into public.payments (reference, state) values ($1, $2)', [reference, allocation.state])
      await db.query('insert into public.allocations values ($1, $2, $3)', [allocation.billReference, reference, allocation.amount])
    }
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [staff])
    await db.exec('set role authenticated')
  })

  afterAll(async () => { await db?.close() })

  it('writes allocations oldest first and returns the same receipt on retry', async () => {
    const first = await db.query<{ receipt: string }>(record, input)
    const retry = await db.query<{ receipt: string }>(record, [...input.slice(0, 3), ['RG-1043', 'RG-1048'], ...input.slice(4)])
    expect(first.rows[0].receipt).toMatch(/^CASH-\d+$/)
    expect(retry.rows).toEqual(first.rows)

    const { rows } = await db.query<{ snapshot: Snapshot }>('select public.credit_book_dashboard() as snapshot')
    const { bills, allocations } = rows[0].snapshot
    expect(summarize(bills, allocations, demoDate, 'Raigam').rows.map((bill) => [bill.reference, bill.balance]))
      .toEqual([['RG-1043', 0], ['RG-1048', 300_000]])

    await db.exec('reset role')
    const { rows: receipts } = await db.query(
      'select amount, bill_reference from public.allocations where payment_reference = $1 order by bill_reference',
      [first.rows[0].receipt],
    )
    expect(receipts).toEqual([
      { amount: 1_050_000, bill_reference: 'RG-1043' },
      { amount: 50_000, bill_reference: 'RG-1048' },
    ])
  })

  it('rolls back the payment and all allocations when its amount exceeds the selected balance', async () => {
    await expect(db.query(record, [...input.slice(0, 4), 1_400_001, demoDate])).rejects.toMatchObject({ code: 'P0001' })
    await db.exec('reset role')
    const { rows } = await db.query('select count(*)::int as count from public.payments where request_id = $1', [request])
    expect(rows).toEqual([{ count: 0 }])
    const allocations = await db.query('select count(*)::int as count from public.allocations')
    expect(allocations.rows).toEqual([{ count: demoAllocations.length }])
  })

  it('rejects bills from another company and callers without a staff role', async () => {
    await expect(db.query(record, [...input.slice(0, 3), ['RG-1043', 'WP-2131'], ...input.slice(4)]))
      .rejects.toMatchObject({ code: '22023' })
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [outsider])
    await expect(db.query(record, input)).rejects.toMatchObject({ code: '42501' })
    await db.exec('set role anon')
    await expect(db.query(record, input)).rejects.toMatchObject({ code: '42501' })
  })

  it('rejects a reused request key with a different amount', async () => {
    await db.query(record, input)
    await expect(db.query(record, [...input.slice(0, 4), 100, demoDate])).rejects.toMatchObject({ code: '22023' })
  })
})
