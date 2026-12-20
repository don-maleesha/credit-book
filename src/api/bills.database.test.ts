import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Snapshot } from './'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '40920000-0000-4000-8000-000000000001'
const clerk = '40920000-0000-4000-8000-000000000002'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
const day = (offset: number) => {
  const date = new Date(today + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}
let db: PGlite
let printed = 0

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function value<T>(sql: string, params: unknown[] = []) {
  const { rows } = await db.query<{ v: T }>(sql, params)
  return rows[0].v
}
async function balance(reference: string) {
  await db.exec('reset role')
  const result = await value<number>('select public.bill_balance($1) as v', [reference])
  await db.exec('set role authenticated')
  return result
}
async function shop(name: string) {
  await as(owner)
  return value<number>('select public.add_customer($1, $2, $3, $4, $5, $6, $7, $8) as v', [name, 'Matale', '', '', '', [1, 2], 0, 30])
}
const bill = (customer: number, amount: number, daysAgo = 3, company = 1) =>
  value<string>('select public.add_bill($1, $2, $3, $4, $5, $6) as v', [customer, company, 'P' + ++printed, day(-daysAgo), amount, 30])
const cash = (customer: number, reference: string, amount: number) =>
  value<string>('select public.record_payment($1, $2, 1, $3, $4, $5, $6) as v', [crypto.randomUUID(), customer, [reference], amount, today, 'cash'])
const correct = (reference: string, no: string, date: string, amount: number, period: number, reason: string) =>
  db.query('select public.correct_bill($1, $2, $3, $4, $5, $6)', [reference, no, date, amount, period, reason])
const note = (reference: string, amount: number, reason = 'Damaged goods returned', on: string | null = null) =>
  value<string>('select public.add_credit_note($1, $2, $3, $4) as v', [reference, amount, reason, on])
type Dashboard = Snapshot & {
  bills: (Snapshot['bills'][number] & { cancelled: { on: string; reason: string } | null })[]
  creditNotes: { reference: string; bill: string; amount: number; reason: string; issuedOn: string; cancelled: { on: string; reason: string } | null }[]
  corrections: { bill: string; on: string; reason: string; before: Record<string, unknown>; after: Record<string, unknown> }[]
}
const dashboard = () => asOwnerOfDatabase(() => value<Dashboard>('select public.credit_book_dashboard() as v'))

/** Runs as the database owner: for functions the API may not call, used here as a reference. */
async function asOwnerOfDatabase<T>(run: () => Promise<T>) {
  const { rows } = await db.query<{ role: string }>('select current_user as role')
  await db.exec('reset role')
  try { return await run() } finally { await db.exec(`set role ${rows[0].role}`) }
}

describe('bill corrections, cancellation and credit notes (step 5)', () => {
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
    await db.exec(`insert into public.companies (id, name, bill_prefix) overriding system value values
      (1, 'Raigam', 'RG'), (2, 'Wijaya Products', 'WP')`)
    await db.query('insert into auth.users values ($1), ($2)', [owner, clerk])
    await db.query("insert into public.staff values ($1, 'owner'), ($2, 'clerk')", [owner, clerk])
  })

  afterAll(async () => { await db?.close() })

  it('lets only the owner correct a bill, with a reason; the history keeps before and after (FR-16, FR-17, BR-5, BR-6)', async () => {
    const customer = await shop('Correction Stores')
    const first = await bill(customer, 50_000)
    const other = await bill(customer, 10_000)
    const otherNo = 'P' + printed
    await as(clerk)
    await expect(correct(first, 'P900', day(-3), 60_000, 30, 'Typo')).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    await expect(correct(first, 'P900', day(-3), 60_000, 30, ' ')).rejects.toMatchObject({ code: '22023' })
    await expect(correct(first, otherNo, day(-3), 60_000, 30, 'Typo')).rejects.toMatchObject({ code: '23505', message: expect.stringContaining(other) })
    await expect(correct(first, 'P900', day(1), 60_000, 30, 'Typo')).rejects.toMatchObject({ code: '22023' })
    await correct(first, ' P900 ', day(-5), 60_000, 45, 'Printed number typed wrong')
    const snapshot = await dashboard()
    expect(snapshot.bills.find((item) => item.reference === first)).toMatchObject({ billNo: 'P900', billDate: day(-5), dueDate: day(40), amount: 60_000 })
    expect(snapshot.corrections.filter((item) => item.bill === first)).toEqual([{
      bill: first, on: today, reason: 'Printed number typed wrong',
      before: { billNo: 'P' + (printed - 1), billDate: day(-3), amount: 50_000, creditPeriod: 30 },
      after: { billNo: 'P900', billDate: day(-5), amount: 60_000, creditPeriod: 45 },
    }])

    // The amount cannot drop below what is already paid.
    await cash(customer, first, 20_000)
    await note(first, 5_000)
    await expect(correct(first, 'P900', day(-5), 24_000, 45, 'Discount')).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('Rs 250.00') })
    await correct(first, 'P900', day(-5), 25_000, 45, 'Agreed price')
    expect(await balance(first)).toBe(0)
  })

  it('cancels a bill only once its payments are reversed and its credit notes cancelled (FR-17, BR-6)', async () => {
    const customer = await shop('Cancel Corner')
    const open = await bill(customer, 30_000)
    await as(clerk)
    const receipt = await cash(customer, open, 10_000)
    const credit = await note(open, 2_000)
    await expect(db.query('select public.cancel_bill($1, $2)', [open, 'Wrong shop'])).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    await expect(db.query('select public.cancel_bill($1, $2)', [open, ''])).rejects.toMatchObject({ code: '22023' })
    await expect(db.query('select public.cancel_bill($1, $2)', [open, 'Wrong shop'])).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('payments') })
    await db.query('select public.reverse_payment($1, $2)', [receipt, 'Wrong shop'])
    await expect(db.query('select public.cancel_bill($1, $2)', [open, 'Wrong shop'])).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('credit notes') })
    await db.query('select public.cancel_credit_note($1, $2)', [credit, 'Bill was wrong'])
    await db.query('select public.cancel_bill($1, $2)', [open, 'Wrong shop'])
    expect(await balance(open)).toBe(0)
    expect((await dashboard()).bills.find((item) => item.reference === open)?.cancelled).toEqual({ on: today, reason: 'Wrong shop' })
    await expect(db.query('select public.cancel_bill($1, $2)', [open, 'Again'])).rejects.toMatchObject({ code: '55000' })
    await expect(correct(open, 'X1', today, 30_000, 30, 'Fix')).rejects.toMatchObject({ code: '55000' })
    await expect(note(open, 100)).rejects.toMatchObject({ code: '55000' })
    await expect(cash(customer, open, 100)).rejects.toMatchObject({ code: 'P0001' })

    await db.exec('reset role')
    const { rows } = await db.query<{ action: string; reason: string }>("select action, reason from public.audit_log where entity = 'bills' and entity_id = $1 order by id", [open])
    expect(rows.map((row) => [row.action, row.reason])).toEqual([['insert', null], ['cancel', 'Wrong shop']])
  })

  it('lets only the owner restore a cancelled bill, with a reason; the cancel stays in its history', async () => {
    const customer = await shop('Restore Rooms')
    const open = await bill(customer, 40_000)
    await as(owner)
    await expect(db.query('select public.restore_bill($1, $2)', [open, 'Not cancelled'])).rejects.toMatchObject({ code: '55000' })
    await db.query('select public.cancel_bill($1, $2)', [open, 'Wrong shop'])
    await as(clerk)
    await expect(db.query('select public.restore_bill($1, $2)', [open, 'Cancelled by mistake'])).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    await expect(db.query('select public.restore_bill($1, $2)', [open, ' '])).rejects.toMatchObject({ code: '22023' })
    await expect(db.query('select public.restore_bill($1, $2)', ['BL-999999', 'Mistake'])).rejects.toMatchObject({ code: '22023' })
    await db.query('select public.restore_bill($1, $2)', [open, 'Cancelled by mistake'])
    expect(await balance(open)).toBe(40_000)
    await expect(db.query('select public.restore_bill($1, $2)', [open, 'Again'])).rejects.toMatchObject({ code: '55000' })
    // Owed again, so it can be paid; cancelled and restored a second time, both rounds stay in the history.
    await as(clerk)
    const receipt = await cash(customer, open, 5_000)
    await as(owner)
    await db.query('select public.reverse_payment($1, $2)', [receipt, 'Test'])
    await db.query('select public.cancel_bill($1, $2)', [open, 'Wrong again'])
    await db.query('select public.restore_bill($1, $2)', [open, 'Right after all'])
    const slice = await value<Dashboard & { restorations: unknown[] }>('select public.credit_book_bill($1) as v', [open])
    expect(slice.bills[0].cancelled).toBeNull()
    expect(slice.restorations).toEqual([
      { bill: open, on: today, reason: 'Cancelled by mistake', cancelledOn: today, cancelReason: 'Wrong shop', amount: 40_000 },
      { bill: open, on: today, reason: 'Right after all', cancelledOn: today, cancelReason: 'Wrong again', amount: 40_000 },
    ])
    expect(((await dashboard()) as Dashboard & { restorations: { bill: string }[] }).restorations.filter((item) => item.bill === open)).toHaveLength(2)

    await db.exec('reset role')
    const { rows } = await db.query<{ action: string; reason: string }>("select action, reason from public.audit_log where entity = 'bills' and entity_id = $1 order by id", [open])
    expect(rows.map((row) => [row.action, row.reason])).toEqual([
      ['insert', null], ['cancel', 'Wrong shop'], ['restore', 'Cancelled by mistake'], ['cancel', 'Wrong again'], ['restore', 'Right after all'],
    ])
  })

  it('restores a bill only while its company is active and the shop still deals with it', async () => {
    const customer = await shop('Restore Rules')
    const open = await bill(customer, 15_000, 3, 2)
    await as(owner)
    await db.query('select public.cancel_bill($1, $2)', [open, 'Wrong company'])
    await db.exec('reset role')
    await db.query('update public.companies set active = false where id = 2')
    await as(owner)
    await expect(db.query('select public.restore_bill($1, $2)', [open, 'Mistake'])).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('no longer active') })
    await db.exec('reset role')
    await db.query('update public.companies set active = true where id = 2')
    await db.query('update public.customer_companies set active = false where customer_id = $1 and company_id = 2', [customer])
    await as(owner)
    await expect(db.query('select public.restore_bill($1, $2)', [open, 'Mistake'])).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('Wijaya Products') })
    await db.exec('reset role')
    await db.query('update public.customer_companies set active = true where customer_id = $1 and company_id = 2', [customer])
    await as(owner)
    await db.query('select public.restore_bill($1, $2)', [open, 'Mistake'])
    expect(await balance(open)).toBe(15_000)
  })

  it('lets owner or clerk add a credit note up to the balance; only the owner cancels one (FR-33, BR-1)', async () => {
    const customer = await shop('Returns Mart')
    const open = await bill(customer, 20_000, 10)
    await as(clerk)
    await expect(note(open, 0)).rejects.toMatchObject({ code: '22023' })
    await expect(note(open, 100, ' ')).rejects.toMatchObject({ code: '22023' })
    await expect(note(open, 100, 'Return', day(-11))).rejects.toMatchObject({ code: '22023' })
    await expect(note(open, 100, 'Return', day(1))).rejects.toMatchObject({ code: '22023' })
    const first = await note(open, 5_000, 'Expired stock', day(-2))
    expect(first).toMatch(/^CN-\d{6}$/)
    expect(await balance(open)).toBe(15_000)
    await expect(note(open, 15_001)).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('Rs 150.00') })
    await expect(db.query('select public.cancel_credit_note($1, $2)', [first, 'Mistake'])).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    await db.query('select public.cancel_credit_note($1, $2)', [first, 'Entered twice'])
    expect(await balance(open)).toBe(20_000)
    await expect(db.query('select public.cancel_credit_note($1, $2)', [first, 'Again'])).rejects.toMatchObject({ code: '55000' })
    expect((await dashboard()).creditNotes.find((item) => item.reference === first)).toEqual({
      reference: first, bill: open, amount: 5_000, reason: 'Expired stock', issuedOn: day(-2), cancelled: { on: today, reason: 'Entered twice' },
    })

    // A payment now only fills what the credit notes leave.
    const second = await note(open, 8_000)
    const receipt = await value<string>('select public.record_payment($1, $2, 1, $3, $4, $5, $6) as v', [crypto.randomUUID(), customer, [open], 15_000, today, 'cash'])
    expect(await balance(open)).toBe(0)
    expect((await dashboard()).payments?.find((item) => item.reference === receipt)?.allocations).toEqual([{ bill: open, amount: 12_000 }])
    expect(second).not.toBe(first)
  })
})
