import type { Customer, Ledger } from '../domain/model'
import type { AuditPage, CompanySummary, Queries } from '../domain/queries'
import type { StatementPage } from '../domain/statement'
import { client } from './client'
import type { ServerPayment, Snapshot } from './dashboard'
import { billFromRow, ledgerFromSnapshot, paymentFromServer, type ServerBillRow } from './mapping'

/** Calls one database function. The tests pass their own, backed by an in-memory database. */
export type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<unknown>

export const rpc: Rpc = async (fn, args) => {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc(fn, args)
  if (error) throw error
  return data
}

type ServerSummary = Omit<CompanySummary, 'followUp'> & { followUp: ServerBillRow[] }
type ServerBillList = { all: number; counts: Record<string, number>; rows: ServerBillRow[] }
type ServerCustomerList = { total: number; rows: { id: number; outstanding: number; overdue: number; all: number; oldest: number }[] }
type ServerChequeList = { counts: Record<string, number>; amount: number; rows: ServerPayment[] }

/** NFR-1: each screen's question, answered by one database function (migration 202612110001). */
export function serverQueries(call: Rpc, customers: Customer[], today: string): Queries {
  const slice = (snapshot: Snapshot): Ledger => ledgerFromSnapshot(snapshot, customers, today).ledger
  return {
    async summary() {
      const rows = await call('credit_book_summary') as ServerSummary[]
      return rows.map((row) => ({ ...row, followUp: row.followUp.map(billFromRow) }))
    },
    async bills(query) {
      const data = await call('credit_book_bill_list', {
        company_name: query.company, bill_status: query.status, search_text: query.search.trim(), route_name: query.route,
        date_from: query.from || null, date_to: query.to || null, page_size: query.limit, page_offset: query.offset,
      }) as ServerBillList
      return { all: data.all, counts: data.counts, rows: data.rows.map(billFromRow) }
    },
    async bill(ref) {
      const data = await call('credit_book_bill', { bill_reference: ref }) as Snapshot | null
      return data ? slice(data) : null
    },
    async customer(id) {
      // Shops known only by name (bills entered before shops were registered) have no records of their own.
      if (!/^\d+$/.test(id)) return { customers, bills: [], payments: [], creditNotes: [] }
      return slice(await call('credit_book_customer', { customer_id: Number(id) }) as Snapshot)
    },
    async customers(query) {
      const data = await call('credit_book_customer_list', {
        company_name: query.company, search_text: query.search.trim(), page_size: query.limit, page_offset: query.offset,
      }) as ServerCustomerList
      return { total: data.total, rows: data.rows.map((row) => ({ id: String(row.id), out: row.outstanding, overdue: row.overdue, all: row.all, oldest: row.oldest })) }
    },
    async ageing(query) {
      const data = await call('credit_book_ageing_page', { company_name: query.company, page_size: query.limit, page_offset: query.offset }) as
        { count: number; totals: number[]; rows: { customerId: number; buckets: number[] }[] }
      return { count: data.count, totals: data.totals, rows: data.rows.map((row) => ({ customer: String(row.customerId), buckets: row.buckets })) }
    },
    async statement(query) {
      // Shops known only by name (bills entered before shops were registered) have no records of their own.
      if (!/^\d+$/.test(query.customer)) return { count: 0, opening: 0, closing: 0, uncleared: false, rows: [] }
      return await call('credit_book_statement', {
        shop_id: Number(query.customer), company_name: query.company, date_from: query.from || null, date_to: query.to || null,
        page_size: query.limit, page_offset: query.offset,
      }) as StatementPage
    },
    async cheques(query) {
      const data = await call('credit_book_cheque_list', {
        company_name: query.company, tab: query.tab, page_size: query.limit, page_offset: query.offset,
      }) as ServerChequeList
      const counts = { Received: 0, Deposited: 0, Cleared: 0, Bounced: 0, All: 0, ...data.counts }
      return { counts, amount: data.amount, rows: data.rows.map((payment) => paymentFromServer(payment)) }
    },
    async collections(query) {
      const data = await call('credit_book_collections_page', {
        company_name: query.company, date_from: query.from || null, date_to: query.to || null, page_size: query.limit, page_offset: query.offset,
      }) as { totals: { company: string; method: 'cash' | 'cheque'; count: number; amount: number }[]; count: number; rows: ServerPayment[] }
      return {
        totals: data.totals.map((total) => ({ ...total, method: total.method === 'cash' ? 'Cash' as const : 'Cheque' as const })),
        count: data.count,
        rows: data.rows.map((payment) => paymentFromServer(payment)),
      }
    },
    async bankRun(query) {
      const data = await call('credit_book_bank_run_page', {
        company_name: query.company, up_to: query.upTo || null, page_size: query.limit, page_offset: query.offset,
      }) as { count: number; amount: number; rows: ServerPayment[] }
      return { count: data.count, amount: data.amount, rows: data.rows.map((payment) => paymentFromServer(payment)) }
    },
    async auditLog(query) {
      return await call('credit_book_audit_log', {
        entity_name: query.entity, record_text: query.record.trim(), user_filter: query.user || null,
        date_from: query.from || null, date_to: query.to || null, page_size: query.limit, page_offset: query.offset,
      }) as AuditPage
    },
    async billNumbers(lookups) {
      if (!lookups.length) return []
      const rows = await call('credit_book_bill_numbers', { lookups }) as { company: string; no: string; reference: string; customerId: number; balance: number }[]
      return rows.map((row) => ({ company: row.company, no: row.no, reference: row.reference, customer: String(row.customerId), balance: row.balance }))
    },
    async chequeLookup(no, bank) {
      const rows = await call('credit_book_cheque_lookup', { cheque_no: no, bank_name: bank }) as ServerPayment[]
      return rows.map((payment) => paymentFromServer(payment))
    },
  }
}
