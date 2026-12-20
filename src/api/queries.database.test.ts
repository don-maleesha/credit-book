import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '../domain/catalog'
import type { Bill, BillFilter, ChequeTab, Ledger } from '../domain/model'
import { ledgerQueries, scopeSummary, type BillQuery, type CompanySummary, type Queries } from '../domain/queries'
import type { Snapshot } from './dashboard'
import { customersFromCatalog, ledgerFromServer } from './mapping'
import { serverQueries, type Rpc } from './queries'

// NFR-1 (migration 202612110001): each screen's database function must give the same answer as the
// screen model worked out from the whole ledger, which is how the app worked before.
const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>

const owner = '40930000-0000-4000-8000-000000000001'
const clerk = '40930000-0000-4000-8000-000000000002'
const stranger = '40930000-0000-4000-8000-000000000003'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
const day = (offset: number) => {
  const date = new Date(today + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}
let db: PGlite
let printed = 0
let server: Queries
let reference: Queries
let refs: string[] = []
let shops: Record<string, string> = {}
let receipts = { returned: '', again: '' }

async function as(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
async function value<T>(sql: string, params: unknown[] = []) {
  const { rows } = await db.query<{ v: T }>(sql, params)
  return rows[0].v
}
/** The app's rpc, backed by the in-memory database. */
const call: Rpc = async (fn, args = {}) => {
  const keys = Object.keys(args)
  return value(`select public.${fn}(${keys.map((key, index) => `${key} => $${index + 1}`).join(', ')}) as v`, keys.map((key) => args[key]))
}
const shop = (name: string, town: string, route: string, companies: number[]) =>
  value<number>('select public.add_customer($1, $2, $3, $4, $5, $6, $7, $8) as v', [name, town, '', '', route, companies, 500_000, 30])
const bill = (customer: number, company: number, amount: number, daysAgo: number) =>
  value<string>('select public.add_bill($1, $2, $3, $4, $5, $6) as v', [customer, company, 'P' + ++printed, day(-daysAgo), amount, 30])
type Pay = { customer: number; company: number; bills: string[]; amount: number; cheque?: { no: string; bank: number; date?: string; redeposit?: string } }
const pay = ({ customer, company, bills, amount, cheque }: Pay) =>
  value<string>('select public.record_payment($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as v', [
    crypto.randomUUID(), customer, company, bills, amount, today, cheque ? 'cheque' : 'cash',
    cheque?.no ?? null, cheque?.bank ?? null, null, cheque ? cheque.date ?? today : null, cheque?.redeposit ?? null,
  ])
const chequeStatus = (receipt: string, to: string, reason: string | null = null) =>
  db.query('select public.set_cheque_status($1, $2, $3)', [receipt, to, reason])

/** A bill as a list shows it: its fields and sums, without the payments and notes a list does not load. */
const row = (bill: Bill) => ({
  ref: bill.ref, no: bill.no, company: bill.company, customer: bill.customer, date: bill.date, due: bill.due, amount: bill.amount,
  cancelled: bill.cancelled, paid: bill.paid, cleared: bill.cleared, clearing: bill.clearing, bounced: bill.bounced,
  credited: bill.credited, balance: bill.balance, late: bill.late, status: bill.status,
})
const summaryRows = (summary: CompanySummary) => ({ ...summary, followUp: summary.followUp.map(row) })
/** A slice as a screen uses it: every bill in full, with its payments, notes and corrections. Screens sort it themselves. */
const byKey = <T,>(key: (item: T) => string) => (a: T, b: T) => key(a).localeCompare(key(b))
const sliceView = (ledger: Ledger | null) => ledger && {
  bills: [...ledger.bills].sort(byKey((bill) => bill.ref)).map((bill) => ({ ...row(bill), corrections: bill.corrections, notes: bill.notes, pays: bill.pays.map(({ p, amount }) => ({ id: p.id, amount })) })),
  payments: [...ledger.payments].sort(byKey((payment) => payment.id)),
  creditNotes: [...ledger.creditNotes].sort(byKey((note) => note.id)),
}

/** Runs as the database owner: for functions the API may not call, used here as a reference. */
async function asOwnerOfDatabase<T>(run: () => Promise<T>) {
  const { rows } = await db.query<{ role: string }>('select current_user as role')
  await db.exec('reset role')
  try { return await run() } finally { await db.exec(`set role ${rows[0].role}`) }
}

describe('screen queries match the screen model (NFR-1)', () => {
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
    await db.query('insert into auth.users values ($1), ($2), ($3)', [owner, clerk, stranger])
    await db.query("insert into public.staff values ($1, 'owner'), ($2, 'clerk')", [owner, clerk])

    await as(owner)
    const bank = await value<number>('select public.add_bank($1) as v', ['HNB'])
    const alpha = await shop('Alpha Stores', 'Kandy', 'North', [1, 2])
    const beta = await shop('Beta Mart', 'Matale', 'South', [1, 2])
    const gamma = await shop('Gamma Traders', 'Kandy', 'North', [1])
    await shop('Delta Foods', 'Galle', 'South', [2])
    shops = { alpha: String(alpha), beta: String(beta), gamma: String(gamma) }

    const a1 = await bill(alpha, 1, 100_000, 60)
    const a2 = await bill(alpha, 1, 50_000, 10)
    const a3 = await bill(alpha, 2, 80_000, 100)
    const b1 = await bill(beta, 1, 40_000, 45)
    const b2 = await bill(beta, 2, 30_000, 2)
    const c1 = await bill(gamma, 1, 70_000, 200)
    const c2 = await bill(gamma, 1, 20_000, 5)
    refs = [a1, a2, a3, b1, b2, c1, c2]

    await as(clerk)
    await pay({ customer: alpha, company: 1, bills: [a1], amount: 30_000 })
    await pay({ customer: alpha, company: 1, bills: [a2], amount: 60_000 }) // 10,000 kept as shop credit
    const cleared = await pay({ customer: alpha, company: 2, bills: [a3], amount: 80_000, cheque: { no: '100001', bank } })
    await chequeStatus(cleared, 'deposited')
    await chequeStatus(cleared, 'cleared')
    const returned = await pay({ customer: beta, company: 1, bills: [b1], amount: 40_000, cheque: { no: '100002', bank } })
    await chequeStatus(returned, 'deposited')
    await chequeStatus(returned, 'bounced', 'Refer to drawer')
    receipts = { returned, again: await pay({ customer: beta, company: 1, bills: [b1], amount: 40_000, cheque: { no: '100002', bank, redeposit: returned } }) }
    await pay({ customer: beta, company: 2, bills: [b2], amount: 10_000, cheque: { no: '100003', bank, date: day(10) } })
    const wrong = await pay({ customer: gamma, company: 1, bills: [c1], amount: 5_000 })
    await value('select public.add_credit_note($1, $2, $3, $4) as v', [c1, 10_000, 'Damaged goods returned', null])

    await as(owner)
    await db.query('select public.reverse_payment($1, $2)', [wrong, 'Wrong shop'])
    await db.query('select public.correct_bill($1, $2, $3, $4, $5, $6)', [a1, 'P1', day(-60), 110_000, 30, 'Amount typed wrong'])
    await db.query('select public.cancel_bill($1, $2)', [c2, 'Entered twice'])

    await as(clerk)
    const catalog = await value<Catalog>('select public.credit_book_catalog() as v')
    const snapshot = await asOwnerOfDatabase(() => value<Snapshot>('select public.credit_book_dashboard() as v'))
    reference = ledgerQueries(ledgerFromServer(snapshot, catalog, today).ledger, today)
    server = serverQueries(call, customersFromCatalog(catalog), today)
  })

  afterAll(async () => { await db?.close() })

  it('dashboard and menu badges, for all companies and each one', async () => {
    const [mine, expected] = [await server.summary(), await reference.summary()]
    for (const company of ['', 'Raigam', 'Wijaya Products']) {
      expect(summaryRows(scopeSummary(mine, company))).toEqual(summaryRows(scopeSummary(expected, company)))
    }
    // Not a match of two empty answers. a1 and c1 are overdue; b1 is paid by the cheque presented again,
    // which is waiting to be banked; the reversed payment and the cancelled bill no longer count.
    const all = scopeSummary(mine, '')
    expect(all).toMatchObject({ overdueBills: 2, overdue: 80_000 + 60_000, ready: 1, readyAmount: 40_000, bounced: 0, waiting: 50_000, collected: 170_000 })
    expect(all.outstanding).toBe(80_000 + 60_000 + 20_000)
    expect(all.followUp.map((item) => item.ref)).toEqual([refs[5], refs[0]])
  })

  it('bill list pages, tabs, search and filters', async () => {
    const base: BillQuery = { company: '', status: 'All', search: '', route: '', from: '', to: '', offset: 0, limit: 50 }
    const cases: Partial<BillQuery>[] = [
      {}, { status: 'Overdue' }, { status: 'Cancelled' }, { status: 'Partly paid' }, { status: 'Paid' }, { status: 'Pending' },
      { company: 'Raigam' }, { company: 'Wijaya Products', status: 'Overdue' as BillFilter },
      { search: 'alpha' }, { search: 'MATALE' }, { search: 'p3' }, { search: refs[4].toLowerCase() },
      { route: 'North' }, { from: day(-50), to: day(-3) }, { limit: 2, offset: 2 },
    ]
    for (const item of cases) {
      const query = { ...base, ...item }
      const [mine, expected] = [await server.bills(query), await reference.bills(query)]
      expect({ ...mine, rows: mine.rows.map(row) }, JSON.stringify(item)).toEqual({ ...expected, rows: expected.rows.map(row) })
    }
    const all = await server.bills(base)
    expect(all.all).toBe(7)
    expect(all.counts).toEqual({ Overdue: 2, Paid: 3, 'Partly paid': 1, Cancelled: 1 })
  })

  it('one bill and one shop, with every payment, credit note and correction', async () => {
    for (const ref of [...refs, 'BL-999999']) {
      expect(sliceView(await server.bill(ref)), ref).toEqual(sliceView(await reference.bill(ref)))
    }
    expect(await server.bill('BL-999999')).toBeNull()
    for (const id of [...Object.values(shops), '999']) {
      expect(sliceView(await server.customer(id)), id).toEqual(sliceView(await reference.customer(id)))
    }
    const a1 = (await server.bill(refs[0]))!.bills[0]
    expect(a1.corrections?.[0]).toMatchObject({ reason: 'Amount typed wrong', before: { amount: 100_000 }, after: { amount: 110_000 } })
  })

  it('shop list, ageing, cheque tabs and the duplicate-cheque check', async () => {
    for (const query of [
      { company: '', search: '', offset: 0, limit: 50 }, { company: 'Raigam', search: '', offset: 0, limit: 50 },
      { company: '', search: 'kandy', offset: 0, limit: 50 }, { company: '', search: '', offset: 1, limit: 2 },
    ]) expect(await server.customers(query), JSON.stringify(query)).toEqual(await reference.customers(query))
    for (const company of ['', 'Raigam', 'Wijaya Products']) {
      for (const [offset, limit] of [[0, 10], [0, 1], [1, 1], [2, 10]]) {
        const query = { company, offset, limit }
        expect(await server.ageing(query), JSON.stringify(query)).toEqual(await reference.ageing(query))
      }
    }
    // A page of the ageing report: the totals still cover every shop.
    const ageing = await server.ageing({ company: '', offset: 0, limit: 1 })
    expect([ageing.count, ageing.rows.length, ageing.rows[0].customer]).toEqual([3, 1, shops.gamma])
    expect(ageing.totals.reduce((a, b) => a + b, 0)).toBe(80_000 + 60_000 + 20_000)

    for (const tab of ['Received', 'Deposited', 'Cleared', 'Bounced', 'All'] as ChequeTab[]) {
      for (const company of ['', 'Raigam']) {
        const query = { company, tab, offset: 0, limit: 50 }
        expect(await server.cheques(query), JSON.stringify(query)).toEqual(await reference.cheques(query))
      }
    }
    expect((await server.cheques({ company: '', tab: 'All', offset: 1, limit: 1 })).rows).toHaveLength(1)
    // Step 8: the returned cheque names the payment that presented it again, so the Bounced tab shows it is done.
    const bounced = (await server.cheques({ company: '', tab: 'Bounced', offset: 0, limit: 50 })).rows
    expect(bounced.map((payment) => [payment.id, payment.cheque?.redepositedAs])).toEqual([[receipts.returned, receipts.again]])
    expect(await server.chequeLookup('100002', 'HNB')).toEqual(await reference.chequeLookup('100002', 'HNB'))
    expect(await server.chequeLookup('100002', 'HNB')).toHaveLength(2)
  })

  it('collections by date, company and method, and the bank run list (step 9)', async () => {
    const page = { offset: 0, limit: 50 }
    for (const query of [
      { company: '', from: today, to: today, ...page }, { company: 'Raigam', from: '', to: '', ...page }, { company: 'Wijaya Products', from: day(-30), to: today, ...page },
      { company: '', from: day(-30), to: day(-1), ...page }, { company: '', from: '', to: '', offset: 2, limit: 3 },
    ]) expect(await server.collections(query), JSON.stringify(query)).toEqual(await reference.collections(query))
    const all = await server.collections({ company: '', from: today, to: today, ...page })
    // Seven payments came in today; the reversed one and the returned cheque do not count.
    expect(all.count).toBe(7)
    expect(all.totals).toEqual([
      { company: 'Raigam', method: 'Cash', count: 2, amount: 90_000 },
      { company: 'Raigam', method: 'Cheque', count: 1, amount: 40_000 },
      { company: 'Wijaya Products', method: 'Cheque', count: 2, amount: 90_000 },
    ])
    expect((await server.collections({ company: '', from: day(-30), to: day(-1), ...page })).count).toBe(0)
    // One page of 3, from the third payment; the totals and count still cover the whole range.
    const paged = await server.collections({ company: '', from: today, to: today, offset: 2, limit: 3 })
    expect([paged.count, paged.rows.length, paged.totals]).toEqual([7, 3, all.totals])

    for (const query of [{ company: '', upTo: today, ...page }, { company: '', upTo: day(10), ...page }, { company: 'Wijaya Products', upTo: day(30), ...page },
      { company: '', upTo: day(10), offset: 1, limit: 1 }]) {
      expect(await server.bankRun(query), JSON.stringify(query)).toEqual(await reference.bankRun(query))
    }
    // The cheque presented again is due today; the post-dated one only from day 10.
    expect((await server.bankRun({ company: '', upTo: today, ...page })).rows.map((payment) => payment.id)).toEqual([receipts.again])
    expect(await server.bankRun({ company: '', upTo: day(10), offset: 1, limit: 1 })).toMatchObject({ count: 2, amount: 50_000 })
  })

  it('statement lines with the running balance, a page at a time (FR-40)', async () => {
    for (const customer of [...Object.values(shops), '999']) {
      for (const company of ['', 'Raigam', 'Wijaya Products']) {
        for (const range of [{ from: '', to: '' }, { from: day(-50), to: '' }, { from: '', to: day(-20) }, { from: day(-70), to: day(-5) }, { from: day(1), to: '' }]) {
          for (const [offset, limit] of [[0, 50], [1, 2]]) {
            const query = { customer, company, ...range, offset, limit }
            expect(await server.statement(query), JSON.stringify(query)).toEqual(await reference.statement(query))
          }
        }
      }
    }
    // Gamma: a bill with a credit note, a reversed payment and a cancelled bill, all on the statement.
    const gamma = await server.statement({ customer: shops.gamma, company: '', from: '', to: '', offset: 0, limit: 50 })
    expect(gamma.rows.map((line) => [line.kind, line.debit, line.credit, line.struck])).toEqual([
      ['bill', 70_000, 0, false], ['bill', 20_000, 0, true], ['creditNote', 0, 10_000, false], ['payment', 0, 5_000, true],
      ['billCancelled', 0, 20_000, false], ['reversal', 5_000, 0, false],
    ])
    expect([gamma.closing, gamma.uncleared]).toEqual([60_000, false])
    // Beta: the returned cheque adds its amount back; the cheque presented again is not cleared yet.
    const beta = await server.statement({ customer: shops.beta, company: 'Raigam', from: '', to: '', offset: 0, limit: 50 })
    expect(beta.rows.map((line) => line.kind)).toEqual(['bill', 'payment', 'payment', 'returned'])
    expect([beta.closing, beta.uncleared]).toEqual([0, true])
  })

  it('tells the new bill form its reference, and only staff can ask', async () => {
    expect((await value<Catalog>('select public.credit_book_catalog() as v')).nextBillReference).toBe('BL-000008')
    await as(stranger)
    await expect(call('credit_book_summary')).rejects.toMatchObject({ code: '42501' })
    await expect(call('credit_book_bill_list')).rejects.toMatchObject({ code: '42501' })
    await expect(call('credit_book_customer', { customer_id: Number(shops.alpha) })).rejects.toMatchObject({ code: '42501' })
    await expect(db.query('select count(*) from public.bill_state')).rejects.toMatchObject({ code: '42501' })
    await expect(db.query("select public.bill_rows_json(array['BL-000001'])")).rejects.toMatchObject({ code: '42501' })
    await as(clerk)
  })
  it('a restored bill keeps its cancel on the statement, in the order things happened', async () => {
    const restored = refs[6]
    await as(owner)
    await db.query('select public.restore_bill($1, $2)', [restored, 'Not entered twice after all'])
    await db.query('select public.cancel_bill($1, $2)', [restored, 'Entered twice, really'])
    await db.query('select public.restore_bill($1, $2)', [restored, 'Still needed'])
    await as(clerk)
    const catalog = await value<Catalog>('select public.credit_book_catalog() as v')
    const now = ledgerQueries(ledgerFromServer(await asOwnerOfDatabase(() => value<Snapshot>('select public.credit_book_dashboard() as v')), catalog, today).ledger, today)
    for (const range of [{ from: '', to: '' }, { from: today, to: '' }, { from: '', to: day(-1) }]) {
      for (const [offset, limit] of [[0, 50], [2, 3]]) {
        const query = { customer: shops.gamma, company: '', ...range, offset, limit }
        expect(await server.statement(query), JSON.stringify(query)).toEqual(await now.statement(query))
      }
    }
    const gamma = await server.statement({ customer: shops.gamma, company: '', from: '', to: '', offset: 0, limit: 50 })
    expect(gamma.rows.map((line) => [line.kind, line.debit, line.credit, line.struck, line.reason])).toEqual([
      ['bill', 70_000, 0, false, null], ['bill', 20_000, 0, false, null], ['creditNote', 0, 10_000, false, 'Damaged goods returned'], ['payment', 0, 5_000, true, null],
      ['billCancelled', 0, 20_000, false, 'Entered twice'], ['billRestored', 20_000, 0, false, 'Not entered twice after all'],
      ['billCancelled', 0, 20_000, false, 'Entered twice, really'], ['billRestored', 20_000, 0, false, 'Still needed'],
      ['reversal', 5_000, 0, false, 'Wrong shop'],
    ])
    expect(gamma.closing).toBe(80_000)
    // The bill and shop pages get the restores too.
    const bill = await server.bill(restored)
    expect(bill?.bills.find((item) => item.ref === restored)?.restored?.map((item) => item.reason)).toEqual(['Not entered twice after all', 'Still needed'])
  })

})
