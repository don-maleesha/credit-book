import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '../domain/catalog'
import type { Snapshot } from './'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '40910000-0000-4000-8000-000000000001'
const clerk = '40910000-0000-4000-8000-000000000002'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
const day = (offset: number) => {
  const date = new Date(today + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}
let db: PGlite
let printed = 0
let bank = 0

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function value<T>(sql: string, params: unknown[] = []) {
  const { rows } = await db.query<{ v: T }>(sql, params)
  return rows[0].v
}
async function shop(name: string) {
  await as(owner)
  return value<number>('select public.add_customer($1, $2, $3, $4, $5, $6, $7, $8) as v', [name, 'Kandy', '', '', '', [1, 2], 0, 30])
}
async function bill(customer: number, amount: number, daysAgo: number, company = 1) {
  return value<string>('select public.add_bill($1, $2, $3, $4, $5, $6) as v', [customer, company, String(++printed), day(-daysAgo), amount, 30])
}
type Pay = { customer: number; bills: string[]; amount: number; company?: number; key?: string; date?: string }
type Cheque = { no?: string; bank?: number | null; branch?: string; date?: string; redeposit?: string }
function pay(input: Pay & { cheque?: Cheque }) {
  const c = input.cheque
  return value<string>('select public.record_payment($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as v', [
    input.key ?? crypto.randomUUID(), input.customer, input.company ?? 1, input.bills, input.amount, input.date ?? today,
    c ? 'cheque' : 'cash', c ? c.no ?? '123456' : null, c ? (c.bank === undefined ? bank : c.bank) : null, c?.branch ?? null,
    c ? c.date ?? today : null, c?.redeposit ?? null,
  ])
}
/** bill_balance is internal, so it is read as the database owner; the caller's role is then restored. */
async function balance(reference: string) {
  await db.exec('reset role')
  const result = await value<number>('select public.bill_balance($1) as v', [reference])
  await db.exec('set role authenticated')
  return result
}
const status = (reference: string, to: string, reason: string | null = null) =>
  db.query('select public.set_cheque_status($1, $2, $3)', [reference, to, reason])
const undo = (reference: string, reason: string) => db.query('select public.undo_cheque_status($1, $2)', [reference, reason])
async function dashboard() {
  return asOwnerOfDatabase(() => value<Snapshot & { payments: ServerPayment[] }>('select public.credit_book_dashboard() as v'))
}
type ServerPayment = {
  reference: string; customerId: number; company: string; method: string; amount: number; receivedOn: string; state: string
  reversed: { on: string; reason: string } | null
  cheque: { no: string; bank: string; branch: string | null; date: string; depositedOn: string | null; clearedOn: string | null; bouncedOn: string | null; bounceReason: string | null; redepositOf: string | null } | null
  allocations: { bill: string; amount: number }[]
}

/** Runs as the database owner: for functions the API may not call, used here as a reference. */
async function asOwnerOfDatabase<T>(run: () => Promise<T>) {
  const { rows } = await db.query<{ role: string }>('select current_user as role')
  await db.exec('reset role')
  try { return await run() } finally { await db.exec(`set role ${rows[0].role}`) }
}

describe('payments, shop credit, reversal and cheques (steps 6 and 7)', () => {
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

  it('applies cash oldest first, keeps the rest as shop credit and numbers receipts RC-000001 (FR-21, FR-22, FR-34, BR-2)', async () => {
    const customer = await shop('Credit Corner')
    const newer = await bill(customer, 50_000, 5)
    const older = await bill(customer, 100_000, 10)
    const other = await bill(customer, 20_000, 3, 2)
    await as(clerk)
    const key = crypto.randomUUID()
    const receipt = await pay({ key, customer, bills: [newer, older], amount: 200_000 })
    expect(receipt).toMatch(/^RC-\d{6}$/)
    expect(await pay({ key, customer, bills: [older, newer], amount: 200_000 })).toBe(receipt)
    await expect(pay({ key, customer, bills: [newer, older], amount: 100 })).rejects.toMatchObject({ code: '22023' })
    expect([await balance(older), await balance(newer)]).toEqual([0, 0])

    const payment = (await dashboard()).payments.find((item) => item.reference === receipt)
    expect(payment).toMatchObject({ customerId: customer, company: 'Raigam', method: 'cash', amount: 200_000, receivedOn: today, state: 'cash', reversed: null, cheque: null })
    expect(payment?.allocations).toEqual([{ bill: older, amount: 100_000 }, { bill: newer, amount: 50_000 }].sort((a, b) => (a.bill < b.bill ? -1 : 1)))
    await db.exec('reset role')
    expect(await value<number>('select public.shop_credit($1, 1) as v', [customer])).toBe(50_000)

    await as(clerk)
    await expect(pay({ customer, bills: [older, other], amount: 100 })).rejects.toMatchObject({ code: '22023' })
    await expect(pay({ customer, bills: [older], amount: 100 })).rejects.toMatchObject({ code: 'P0001' })
    await expect(pay({ customer, bills: [newer], amount: 100, date: day(1) })).rejects.toMatchObject({ code: '22023' })
    await expect(db.query('select public.shop_credit($1, 1)', [customer])).rejects.toMatchObject({ code: '42501' })
  })

  it('applies shop credit to a later bill (FR-34)', async () => {
    const customer = await shop('Advance Stores')
    const first = await bill(customer, 10_000, 9)
    await as(clerk)
    await pay({ customer, bills: [first], amount: 25_000 })
    await expect(db.query('select public.apply_shop_credit($1, 1)', [customer])).rejects.toMatchObject({ code: '55000' })

    await as(owner)
    const later = await bill(customer, 8_000, 2)
    const last = await bill(customer, 9_000, 1)
    await as(clerk)
    expect(await value<number>('select public.apply_shop_credit($1, 1) as v', [customer])).toBe(15_000)
    expect([await balance(later), await balance(last)]).toEqual([0, 2_000])
    await db.exec('reset role')
    expect(await value<number>('select public.shop_credit($1, 1) as v', [customer])).toBe(0)
    const { rows } = await db.query('select bill_reference, amount, created_by from public.allocations where bill_reference = any($1) order by bill_reference', [[later, last]])
    expect(rows).toEqual([{ bill_reference: later, amount: 8_000, created_by: clerk }, { bill_reference: last, amount: 7_000, created_by: clerk }])
  })

  it('checks cheque details: 6 digits from the setting, a listed bank, and only a returned cheque can be re-deposited (FR-19, BR-7)', async () => {
    const customer = await shop('Cheque House')
    const open = await bill(customer, 900_000, 4)
    await as(clerk)
    await expect(pay({ customer, bills: [open], amount: 1_000, cheque: { bank: null } })).rejects.toMatchObject({ code: '22023', message: 'Choose a bank from the list' })
    await expect(db.query('select public.add_bank($1)', ['Bank of Ceylon'])).rejects.toMatchObject({ code: '42501' })
    await expect(db.query('select public.credit_book_banks()')).rejects.toMatchObject({ code: '42501' })

    await as(owner)
    bank = await value<number>('select public.add_bank($1) as v', [' Bank of Ceylon '])
    const closed = await value<number>('select public.add_bank($1) as v', ['Old Bank'])
    await expect(db.query('select public.add_bank($1)', ['bank of ceylon'])).rejects.toMatchObject({ code: '23505' })
    await expect(db.query('select public.update_bank($1, $2)', [closed, 'BANK OF CEYLON'])).rejects.toMatchObject({ code: '23505' })
    await db.query('select public.set_bank_active($1, false)', [closed])
    const catalog = await value<Catalog & { banks: { id: number; name: string }[]; chequeNumberLength: number }>('select public.credit_book_catalog() as v')
    expect(catalog.banks).toEqual([{ id: bank, name: 'Bank of Ceylon' }])
    expect(catalog.chequeNumberLength).toBe(6)
    expect(await value('select public.credit_book_banks() as v')).toEqual([
      { id: bank, name: 'Bank of Ceylon', active: true, cheques: 0 }, { id: closed, name: 'Old Bank', active: false, cheques: 0 }])

    await as(clerk)
    await expect(pay({ customer, bills: [open], amount: 1_000, cheque: { no: '12345' } })).rejects.toMatchObject({ code: '22023', message: 'Cheque number must be 6 digits' })
    await expect(pay({ customer, bills: [open], amount: 1_000, cheque: { no: '12345a' } })).rejects.toMatchObject({ code: '22023' })
    await expect(pay({ customer, bills: [open], amount: 1_000, cheque: { bank: closed } })).rejects.toMatchObject({ code: '22023' })
    const receipt = await pay({ customer, bills: [open], amount: 1_000, cheque: { no: ' 012 345 ', branch: ' Kandy ' } })
    const cheque = (await dashboard()).payments.find((item) => item.reference === receipt)
    expect(cheque).toMatchObject({ method: 'cheque', state: 'in_hand', cheque: { no: '012345', bank: 'Bank of Ceylon', branch: 'Kandy', date: today, depositedOn: null } })
    expect(await balance(open)).toBe(899_000)
    await expect(pay({ customer, bills: [open], amount: 1_000, cheque: { redeposit: receipt } })).rejects.toMatchObject({ code: '22023' })
    await expect(db.query('select public.record_payment($1, $2, 1, $3, 100, $4, $5, $6)', [crypto.randomUUID(), customer, [open], today, 'cash', '123456']))
      .rejects.toMatchObject({ code: '22023' })

    await db.exec("reset role; update public.app_settings set value = '7' where key = 'cheque_number_length'")
    await as(clerk)
    await expect(pay({ customer, bills: [open], amount: 1_000, cheque: {} })).rejects.toMatchObject({ message: 'Cheque number must be 7 digits' })
    await db.exec("reset role; update public.app_settings set value = '6' where key = 'cheque_number_length'")
  })

  it('moves a cheque In hand → Deposited → Cleared or Bounced, and the owner can undo the last step (FR-24 to FR-26, FR-37, BR-3)', async () => {
    const customer = await shop('Lifecycle Mart')
    const open = await bill(customer, 50_000, 6)
    await as(clerk)
    const later = await pay({ customer, bills: [open], amount: 10_000, cheque: { no: '111111', date: day(5) } })
    await expect(status(later, 'deposited')).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('cannot be deposited before then') })
    await expect(status(later, 'cleared')).rejects.toMatchObject({ code: '55000' })

    const cleared = await pay({ customer, bills: [open], amount: 10_000, cheque: { no: '222222', date: day(-1) } })
    await status(cleared, 'deposited')
    await status(cleared, 'cleared')
    await expect(status(cleared, 'bounced', 'Refer to drawer')).rejects.toMatchObject({ code: '55000' })

    const returned = await pay({ customer, bills: [open], amount: 30_000, cheque: { no: '333333' } })
    expect(await balance(open)).toBe(0)
    await status(returned, 'deposited')
    await expect(status(returned, 'bounced', ' ')).rejects.toMatchObject({ code: '22023' })
    await status(returned, 'bounced', 'Refer to drawer')
    expect(await balance(open)).toBe(30_000)
    const snapshot = await dashboard()
    expect(snapshot.payments.find((item) => item.reference === returned)?.cheque).toMatchObject({ depositedOn: today, bouncedOn: today, bounceReason: 'Refer to drawer' })
    expect(snapshot.payments.find((item) => item.reference === cleared)?.cheque).toMatchObject({ depositedOn: today, clearedOn: today })

    await expect(undo(returned, 'Bank error')).rejects.toMatchObject({ code: '42501' })
    await as(owner)
    await expect(undo(returned, ' ')).rejects.toMatchObject({ code: '22023' })
    expect((await db.query<{ v: string }>('select public.undo_cheque_status($1, $2) as v', [returned, 'Bank error'])).rows[0].v).toBe('deposited')
    expect(await balance(open)).toBe(0)
    await undo(returned, 'Not yet banked')
    expect((await dashboard()).payments.find((item) => item.reference === returned)).toMatchObject({ state: 'in_hand', cheque: { depositedOn: null, bouncedOn: null, bounceReason: null } })
    await expect(undo(returned, 'Again')).rejects.toMatchObject({ code: '55000' })

    // Undoing a bounce is refused once another payment has paid the reopened bill.
    await status(returned, 'deposited')
    await status(returned, 'bounced', 'Account closed')
    const cash = await pay({ customer, bills: [open], amount: 30_000 })
    await expect(undo(returned, 'Bank error')).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('Reverse those payments first') })

    // A returned cheque presented again is linked to it, and then its bounce cannot be undone.
    await db.query('select public.reverse_payment($1, $2)', [cash, 'Shop paid by cheque again'])
    const again = await pay({ customer, bills: [open], amount: 30_000, cheque: { no: '333333', redeposit: returned } })
    expect((await dashboard()).payments.find((item) => item.reference === again)?.cheque?.redepositOf).toBe(returned)
    await expect(undo(returned, 'Bank error')).rejects.toMatchObject({ code: '55000', message: expect.stringContaining(again) })
  })

  it('lets only the owner reverse a payment, with a reason; its bills reopen and it stays visible (FR-35, BR-6)', async () => {
    const customer = await shop('Reversal Traders')
    const open = await bill(customer, 40_000, 3)
    await as(clerk)
    const receipt = await pay({ customer, bills: [open], amount: 40_000, cheque: { no: '444444' } })
    await expect(db.query('select public.reverse_payment($1, $2)', [receipt, 'Wrong shop'])).rejects.toMatchObject({ code: '42501' })
    await as(owner)
    await expect(db.query('select public.reverse_payment($1, $2)', [receipt, ''])).rejects.toMatchObject({ code: '22023' })
    await db.query('select public.reverse_payment($1, $2)', [receipt, 'Wrong shop'])
    expect(await balance(open)).toBe(40_000)
    await expect(db.query('select public.reverse_payment($1, $2)', [receipt, 'Again'])).rejects.toMatchObject({ code: '55000' })
    await expect(status(receipt, 'deposited')).rejects.toMatchObject({ code: '55000' })

    const snapshot = await dashboard()
    expect(snapshot.payments.find((item) => item.reference === receipt)).toMatchObject({ reversed: { on: today, reason: 'Wrong shop' }, allocations: [{ bill: open, amount: 40_000 }] })
    expect(snapshot.allocations.some((item) => item.paymentReference === receipt)).toBe(false)
  })

  it('logs every change with user, before and after values and the reason; the log cannot be read or changed by the app (FR-45, NFR-6)', async () => {
    const customer = await shop('Audit Stores')
    const open = await bill(customer, 5_000, 2)
    await as(clerk)
    const receipt = await pay({ customer, bills: [open], amount: 5_000, cheque: { no: '555555' } })
    await status(receipt, 'deposited')
    await status(receipt, 'bounced', 'Signature differs')
    await expect(db.query('select * from public.audit_log')).rejects.toMatchObject({ code: '42501' })

    await db.exec('reset role')
    const { rows } = await db.query<{ user_id: string; entity: string; action: string; before: { state?: string } | null; after: { state?: string }; reason: string | null }>(
      'select user_id, entity, action, before, after, reason from public.audit_log where entity_id = $1 order by id', [receipt])
    expect(rows.map((row) => [row.entity, row.action, row.user_id])).toEqual([
      ['payments', 'insert', clerk], ['cheques', 'insert', clerk], ['allocations', 'insert', clerk],
      ['cheques', 'cheque deposited', clerk], ['payments', 'cheque deposited', clerk],
      ['cheques', 'cheque bounced', clerk], ['payments', 'cheque bounced', clerk],
    ])
    const bounce = rows[rows.length - 1]
    expect([bounce.before?.state, bounce.after.state, bounce.reason]).toEqual(['deposited', 'bounced', 'Signature differs'])
    expect(await value<number>("select count(*)::int as v from public.audit_log where entity = 'bills' and entity_id = $1 and action = 'insert'", [open])).toBe(1)
    expect(await value<number>("select count(*)::int as v from public.audit_log where entity = 'customers' and entity_id = $1", [String(customer)])).toBe(1)

    await expect(db.query('update public.audit_log set reason = null')).rejects.toMatchObject({ code: '42501' })
    await expect(db.query('delete from public.audit_log')).rejects.toMatchObject({ code: '42501' })
  })
})
