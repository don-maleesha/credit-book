import type { Catalog } from '../domain/catalog'
import type { Allocation, Bill } from '../domain/ledger'
import { client } from './client'

/** One payment as the database sends it (migration 202612090001). */
export type ServerPayment = {
  reference: string
  customerId: number | null
  company: string | null
  method: 'cash' | 'cheque'
  amount: number
  receivedOn: string | null
  state: Allocation['state']
  /** FR-47: an opening payment from the import. */
  opening?: boolean
  reversed: { on: string; reason: string } | null
  cheque: {
    no: string; bank: string; branch: string | null; date: string
    depositedOn: string | null; clearedOn: string | null; bouncedOn: string | null; bounceReason: string | null; redepositOf: string | null
    /** Since migration 202612120001. */
    redepositedAs?: string | null
  } | null
  /** billNo arrives with migration 202612110001. */
  allocations: { bill: string; amount: number; billNo?: string }[]
}

/** Bill fields as the audit log records them (migration 202612100001). */
type BillFieldsServer = { billNo: string | null; billDate: string | null; amount: number; creditPeriod: number | null }
export type ServerCreditNote = { reference: string; bill: string; amount: number; reason: string; issuedOn: string; cancelled: { on: string; reason: string } | null }
export type ServerCorrection = { bill: string; on: string; reason: string | null; before: BillFieldsServer; after: BillFieldsServer }
/** A restored bill and the cancel it undid (migration 202612160001). */
export type ServerRestoration = { bill: string; on: string; reason: string | null; cancelledOn: string; cancelReason: string | null; amount: number }

export type Snapshot = {
  bills: (Bill & { cancelled?: { on: string; reason: string } | null })[]
  allocations: Allocation[]
  payments?: ServerPayment[]
  creditNotes?: ServerCreditNote[]
  corrections?: ServerCorrection[]
  restorations?: ServerRestoration[]
}

export async function loadDashboard(): Promise<Snapshot> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_dashboard')
  if (error) throw error
  return data
}

export async function loadCatalog(): Promise<Catalog> {
  if (!client) throw new Error('Supabase is not configured.')
  const { data, error } = await client.rpc('credit_book_catalog')
  if (error) throw error
  return data
}
