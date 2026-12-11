// NFR-1: what each screen asks for. The database answers with one page or one shop at a time
// (supabase/migrations/202612110001_page_queries.sql). ledgerQueries works out the same answers
// from a whole ledger: test mode uses it, and the database tests check the functions against it.
import type { ExistingBill } from './opening'
import { statementPage, type StatementPage, type StatementQuery } from './statement'
import { customerStats, daysBetween, inCompany, type Bill, type BillFilter, type BillStatus, type ChequeTab, type Ledger, type Payment } from './model'

/** The most rows the database sends for one page; lists choose 10, 25, 50 or 100 (store/pageSize.ts). */
export const maxPageSize = 100

/** Dashboard and menu badges for one company. The database sends one per company; scopeSummary adds them up. */
export type CompanySummary = {
  company: string
  outstanding: number
  overdue: number
  overdueBills: number
  /** Cash received and cheques cleared this month. */
  collected: number
  /** Cheques received or deposited, not yet cleared. */
  waiting: number
  /** Cheques in hand whose date has come. */
  ready: number
  readyAmount: number
  /** Returned cheques not yet presented again. */
  bounced: number
  bouncedAmount: number
  /** The five most overdue bills. */
  followUp: Bill[]
}

export type BillQuery = { company: string; status: BillFilter; search: string; route: string; from: string; to: string; offset: number; limit: number }
export type BillList = { all: number; counts: Partial<Record<BillStatus, number>>; rows: Bill[] }
export type CustomerQuery = { company: string; search: string; offset: number; limit: number }
/** What a shop owes in the company in view, its overdue part, what it owes every company, and its oldest overdue bill in days. */
export type CustomerRow = { id: string; out: number; overdue: number; all: number; oldest: number }
export type CustomerList = { total: number; rows: CustomerRow[] }
export type AgeingRow = { customer: string; buckets: number[] }
/** FR-41: a page of the ageing report. Shops with the most money 31 days or more late first, then the most owed. */
export type AgeingQuery = { company: string; offset: number; limit: number }
/** totals: the five buckets for every shop in the report, not just this page. */
export type AgeingPage = { count: number; totals: number[]; rows: AgeingRow[] }
export type ChequeQuery = { company: string; tab: ChequeTab; offset: number; limit: number }
export type ChequeList = { counts: Record<ChequeTab, number>; amount: number; rows: Payment[] }
/** FR-43: payments received from one day to another, a page at a time. */
export type CollectionsQuery = { company: string; from: string; to: string; offset: number; limit: number }
/** Most rows a report sends at once, for Print and Excel; the totals always cover the whole report. */
export const reportRows = 10_000
export type CollectionsReport = {
  /** Payments that still stand (not reversed, cheque not returned), by company and method. */
  totals: { company: string; method: 'Cash' | 'Cheque'; count: number; amount: number }[]
  /** Every payment received in the range; rows holds one page of them, oldest first. */
  count: number
  rows: Payment[]
}
/** FR-42: cheques in hand whose date has come by upTo, a page at a time. */
export type BankRunQuery = { company: string; upTo: string; offset: number; limit: number }
/** count and amount cover the whole list. */
export type BankRunPage = { count: number; amount: number; rows: Payment[] }

/** FR-46: the audit log, newest first. record matches a reference, a printed bill number or a shop name. */
export type AuditQuery = { entity: string; record: string; user: string; from: string; to: string; offset: number; limit: number }
export type AuditEntry = {
  id: number; at: string; user: string | null; entity: string; entityId: string; action: string
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null
}
export type AuditPage = { count: number; rows: AuditEntry[]; users: { id: string; email: string }[] }

export type Queries = {
  summary(): Promise<CompanySummary[]>
  bills(query: BillQuery): Promise<BillList>
  /** The bill with every payment and credit note on it; null if there is no such bill. */
  bill(ref: string): Promise<Ledger | null>
  /** One shop's bills, payments and credit notes, in every company. */
  customer(id: string): Promise<Ledger>
  customers(query: CustomerQuery): Promise<CustomerList>
  ageing(query: AgeingQuery): Promise<AgeingPage>
  /** FR-40: a page of a shop's statement, with the running balance. */
  statement(query: StatementQuery): Promise<StatementPage>
  cheques(query: ChequeQuery): Promise<ChequeList>
  /** BR-7: payments with this cheque number and bank. */
  chequeLookup(no: string, bank: string): Promise<Payment[]>
  collections(query: CollectionsQuery): Promise<CollectionsReport>
  bankRun(query: BankRunQuery): Promise<BankRunPage>
  /** Owner only. null in test mode, which keeps no audit log. */
  auditLog(query: AuditQuery): Promise<AuditPage | null>
  /** FR-47: which of these printed bill numbers are already in Credit Book. */
  billNumbers(lookups: { company: string; no: string }[]): Promise<ExistingBill[]>
}

const emptySummary = (company: string): CompanySummary => ({
  company, outstanding: 0, overdue: 0, overdueBills: 0, collected: 0, waiting: 0, ready: 0, readyAmount: 0, bounced: 0, bouncedAmount: 0, followUp: [],
})

/** One company's figures, or every company's added up when company is ''. */
export function scopeSummary(rows: CompanySummary[], company: string): CompanySummary {
  const total = emptySummary(company)
  for (const row of rows) {
    if (company && row.company !== company) continue
    total.outstanding += row.outstanding
    total.overdue += row.overdue
    total.overdueBills += row.overdueBills
    total.collected += row.collected
    total.waiting += row.waiting
    total.ready += row.ready
    total.readyAmount += row.readyAmount
    total.bounced += row.bounced
    total.bouncedAmount += row.bouncedAmount
    total.followUp.push(...row.followUp)
  }
  total.followUp = mostOverdue(total.followUp)
  return total
}

const mostOverdue = (bills: Bill[]) => [...bills].sort((a, b) => b.late - a.late || compare(a.ref, b.ref)).slice(0, 5)
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const contains = (value: string | undefined, needle: string) => (value ?? '').toLowerCase().includes(needle)

/**
 * As the database sends payments: each payment line with its bill's printed number, and each
 * returned cheque with the active payment that presented it again (the latest, if several).
 */
function numbered(payments: Payment[], bills: Bill[]) {
  const no = new Map(bills.map((bill) => [bill.ref, bill.no]))
  const again = new Map<string, string>()
  for (const payment of payments) {
    const of = payment.cheque?.redepositOf
    if (of && !payment.reversed && payment.id > (again.get(of) ?? '')) again.set(of, payment.id)
  }
  return payments.map((payment) => ({
    ...payment,
    alloc: payment.alloc.map((item) => ({ ...item, no: item.no ?? no.get(item.bill) ?? item.bill })),
    ...(payment.cheque && again.has(payment.id) ? { cheque: { ...payment.cheque, redepositedAs: again.get(payment.id) } } : {}),
  }))
}

/** The same answers as the database functions, worked out from a whole ledger. */
export function ledgerQueries(ledger: Ledger, today: string): Queries {
  const payments = numbered(ledger.payments, ledger.bills)
  const shop = new Map(ledger.customers.map((customer) => [customer.id, customer]))
  const slice = (bills: Bill[], pays: Payment[]): Ledger => {
    const refs = new Set(bills.map((bill) => bill.ref))
    return { customers: ledger.customers, bills, payments: pays, creditNotes: ledger.creditNotes.filter((note) => refs.has(note.bill)) }
  }

  return {
    async summary() {
      const rows = new Map<string, CompanySummary>()
      const row = (company: string) => rows.get(company) ?? rows.set(company, emptySummary(company)).get(company)!
      for (const bill of ledger.bills) {
        if (bill.balance <= 0) continue
        const item = row(bill.company)
        item.outstanding += bill.balance
        if (bill.status === 'Overdue') { item.overdue += bill.balance; item.overdueBills += 1; item.followUp.push(bill) }
      }
      const month = today.slice(0, 7)
      const active = payments.filter((payment) => !payment.reversed)
      for (const payment of active) {
        const cheque = payment.cheque
        const item = row(payment.company)
        const day = cheque ? (cheque.status === 'Cleared' ? cheque.cleared : undefined) : payment.date
        if (day?.startsWith(month)) item.collected += payment.amount
        if (!cheque) continue
        if (cheque.status === 'Received' || cheque.status === 'Deposited') item.waiting += payment.amount
        if (cheque.status === 'Received' && cheque.date && daysBetween(cheque.date, today) <= 0) { item.ready += 1; item.readyAmount += payment.amount }
        // A returned cheque already presented again needs no more attention.
        if (cheque.status === 'Bounced' && !cheque.redepositedAs) { item.bounced += 1; item.bouncedAmount += payment.amount }
      }
      return [...rows.values()].map((item) => ({ ...item, followUp: mostOverdue(item.followUp) }))
        .sort((a, b) => compare(a.company, b.company))
    },

    async bills(query) {
      const needle = query.search.trim().toLowerCase()
      const base = ledger.bills.filter(inCompany(query.company)).filter((bill) => {
        if (query.from && bill.date < query.from) return false
        if (query.to && bill.date > query.to) return false
        const customer = shop.get(bill.customer)
        if (query.route && customer?.route !== query.route) return false
        return !needle || [bill.no, bill.ref, customer?.name, customer?.town].some((value) => contains(value, needle))
      })
      const counts: BillList['counts'] = {}
      for (const bill of base) counts[bill.status] = (counts[bill.status] ?? 0) + 1
      const rows = base.filter((bill) => query.status === 'All' || bill.status === query.status)
        .sort((a, b) => compare(b.date, a.date) || compare(b.ref, a.ref))
      return { all: base.length, counts, rows: rows.slice(query.offset, query.offset + query.limit) }
    },

    async bill(ref) {
      const bill = ledger.bills.find((item) => item.ref === ref)
      if (!bill) return null
      return slice([bill], payments.filter((payment) => payment.alloc.some((item) => item.bill === ref)))
    },

    async customer(id) {
      const bills = ledger.bills.filter((bill) => bill.customer === id)
      const refs = new Set(bills.map((bill) => bill.ref))
      return slice(bills, payments.filter((payment) => payment.customer === id || payment.alloc.some((item) => refs.has(item.bill))))
    },

    async customers(query) {
      const needle = query.search.trim().toLowerCase()
      const rows = ledger.customers.filter((customer) => !query.company || customer.companies.includes(query.company))
        .filter((customer) => !needle || contains(customer.name, needle) || contains(customer.town, needle))
        .map((customer) => {
          const stats = customerStats(ledger, customer, query.company)
          return { id: customer.id, out: stats.out, overdue: stats.overdue, all: stats.all, oldest: stats.oldest, name: customer.name, town: customer.town }
        })
        .sort((a, b) => b.out - a.out || compare(a.name, b.name) || compare(a.town, b.town))
      return { total: rows.length, rows: rows.slice(query.offset, query.offset + query.limit).map(({ id, out, overdue, all, oldest }) => ({ id, out, overdue, all, oldest })) }
    },

    async ageing(query) {
      const rows = new Map<string, number[]>()
      for (const bill of ledger.bills) {
        if (bill.balance <= 0 || !inCompany(query.company)(bill) || !shop.has(bill.customer)) continue
        const buckets = rows.get(bill.customer) ?? rows.set(bill.customer, [0, 0, 0, 0, 0]).get(bill.customer)!
        const late = bill.late
        buckets[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4] += bill.balance
      }
      const late = (buckets: number[]) => buckets[2] + buckets[3] + buckets[4]
      const sum = (buckets: number[]) => buckets.reduce((a, b) => a + b, 0)
      const list = [...rows].map(([customer, buckets]) => ({ customer, buckets }))
        .sort((a, b) => late(b.buckets) - late(a.buckets) || sum(b.buckets) - sum(a.buckets) || a.customer.localeCompare(b.customer, undefined, { numeric: true }))
      const totals = [0, 0, 0, 0, 0]
      for (const row of list) row.buckets.forEach((value, index) => { totals[index] += value })
      return { count: list.length, totals, rows: list.slice(query.offset, query.offset + query.limit) }
    },

    async statement(query) {
      return statementPage(ledger, query)
    },

    async cheques(query) {
      const cheques = payments.filter((payment) => payment.cheque && inCompany(query.company)(payment))
      // A reversed cheque no longer counts (FR-35); it is listed only under All.
      const inTab = (payment: Payment, tab: ChequeTab) => tab === 'All' || (!payment.reversed && payment.cheque!.status === tab)
      const counts = { Received: 0, Deposited: 0, Cleared: 0, Bounced: 0, All: 0 }
      for (const payment of cheques) for (const tab of Object.keys(counts) as ChequeTab[]) if (inTab(payment, tab)) counts[tab] += 1
      const soonest = query.tab === 'Received'
      const list = cheques.filter((payment) => inTab(payment, query.tab))
        .sort((a, b) => (soonest ? compare(a.cheque!.date, b.cheque!.date) : compare(b.cheque!.date, a.cheque!.date)) || compare(a.id, b.id))
      const amount = list.filter((payment) => !payment.reversed).reduce((total, payment) => total + payment.amount, 0)
      return { counts, amount, rows: list.slice(query.offset, query.offset + query.limit) }
    },

    async chequeLookup(no, bank) {
      return payments.filter((payment) => payment.cheque?.no === no && payment.cheque.bank === bank).sort((a, b) => compare(a.id, b.id))
    },

    async collections(query) {
      const base = payments.filter((payment) => payment.date && inCompany(query.company)(payment)
        && (!query.from || payment.date >= query.from) && (!query.to || payment.date <= query.to))
        .sort((a, b) => compare(a.date!, b.date!) || compare(a.id, b.id))
      const totals = new Map<string, CollectionsReport['totals'][number]>()
      for (const payment of base) {
        if (payment.reversed || payment.cheque?.status === 'Bounced') continue
        const key = payment.company + '|' + payment.method
        const total = totals.get(key) ?? totals.set(key, { company: payment.company, method: payment.method, count: 0, amount: 0 }).get(key)!
        total.count += 1
        total.amount += payment.amount
      }
      return {
        totals: [...totals.values()].sort((a, b) => compare(a.company, b.company) || compare(a.method, b.method)),
        count: base.length,
        rows: base.slice(query.offset, query.offset + query.limit),
      }
    },

    async bankRun(query) {
      const list = payments.filter((payment) => payment.cheque?.status === 'Received' && !payment.reversed && inCompany(query.company)(payment)
        && payment.cheque.date && payment.cheque.date <= query.upTo)
        .sort((a, b) => compare(a.cheque!.date, b.cheque!.date) || compare(a.cheque!.bank, b.cheque!.bank) || compare(a.id, b.id))
      return { count: list.length, amount: list.reduce((total, payment) => total + payment.amount, 0), rows: list.slice(query.offset, query.offset + query.limit) }
    },

    async auditLog() {
      return null
    },

    async billNumbers(lookups) {
      return ledger.bills.filter((bill) => lookups.some((item) => item.company === bill.company && item.no === bill.no))
        .map((bill) => ({ company: bill.company, no: bill.no, reference: bill.ref, customer: bill.customer, balance: bill.balance }))
    },
  }
}
