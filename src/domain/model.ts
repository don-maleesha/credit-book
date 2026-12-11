// Screen data model, ported from docs/credit-book-prototype.html (compute, ageBuckets, custStats).
// Money is integer cents. Dates are ISO strings (YYYY-MM-DD) in Sri Lanka time.

export type Customer = {
  id: string
  name: string
  town: string
  owner: string
  phone: string
  route: string
  /** Credit limit in cents. 0 means no limit. */
  limit: number
  days: number
  companies: string[]
  /** FR-32: a reminder only, never blocks anything. */
  blacklist?: { reason: string; companies?: string[]; on?: string }
}

export type ChequeStatus = 'Received' | 'Deposited' | 'Cleared' | 'Bounced'

export type Cheque = {
  no: string
  bank: string
  date: string
  status: ChequeStatus
  deposited?: string
  cleared?: string
  bounced?: string
  reason?: string
  /** Optional (BR-7). */
  branch?: string
  /** Receipt of the returned cheque this one presents again (BR-7). */
  redepositOf?: string
  /** On a returned cheque: the active payment that presented it again, so it needs no more attention. */
  redepositedAs?: string
}

export type Payment = {
  id: string
  /** null when the server does not send the payment date yet. */
  date: string | null
  customer: string
  company: string
  method: 'Cash' | 'Cheque'
  amount: number
  /** no is the bill's printed number, sent with lists so they can name the bills without loading them. */
  alloc: { bill: string; amount: number; no?: string }[]
  cheque?: Cheque
  /** FR-35: reversed by the owner. The payment stays visible, struck through, and no longer counts. */
  reversed?: { reason: string; on: string }
  /** FR-47: paid on the bill before Credit Book (OB-000123). It has no date and is not counted in Collections. */
  opening?: true
}

export type BillRecord = {
  /** System reference, e.g. BL-000123 (FR-11). */
  ref: string
  /** Printed bill number typed from the paper bill (FR-12). */
  no: string
  company: string
  customer: string
  date: string
  due: string
  amount: number
  cancelled?: { reason: string; on: string }
  /** FR-16, BR-6: owner corrections, oldest first. */
  corrections?: Correction[]
  /** Cancels the owner undid, oldest first. Each keeps the cancel it undid, so the history still shows both. */
  restored?: Restoration[]
}

export type Restoration = { cancelledOn: string; cancelReason: string; on: string; reason: string; amount: number }

/** The fields the owner can correct on a bill (FR-17). days is the credit period. */
export type BillFields = { no: string; date: string; amount: number; days: number }
export type Correction = { on: string; reason: string; before: BillFields; after: BillFields }

/** FR-33: reduces one bill for returns or discounts. Cancelled with a reason, never deleted (BR-6). */
export type CreditNote = { id: string; bill: string; amount: number; reason: string; date: string; cancelled?: { reason: string; on: string } }

export type BillStatus = 'Paid' | 'Partly paid' | 'Pending' | 'Overdue' | 'Cancelled'
/** Tabs of the bill list and the cheque list. */
export type BillFilter = 'All' | BillStatus
export type ChequeTab = ChequeStatus | 'All'

export type Bill = BillRecord & {
  paid: number
  cleared: number
  clearing: number
  bounced: boolean
  pays: { p: Payment; amount: number }[]
  /** Active credit notes (BR-1). */
  credited: number
  notes: CreditNote[]
  balance: number
  late: number
  status: BillStatus
}

export type Ledger = { customers: Customer[]; bills: Bill[]; payments: Payment[]; creditNotes: CreditNote[] }

export function addDays(isoDate: string, days: number) {
  const date = new Date(isoDate + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Whole days from b to a (a - b). */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5)
}

/** Derives paid, balance, lateness and status for every bill (prototype compute()). */
export function compute(customers: Customer[], records: BillRecord[], payments: Payment[], today: string, creditNotes: CreditNote[] = []): Ledger {
  const bills: Bill[] = records.map((record) => ({
    ...record, paid: 0, cleared: 0, clearing: 0, bounced: false, pays: [], credited: 0, notes: [], balance: 0, late: 0, status: 'Pending',
  }))
  const byRef = new Map(bills.map((bill) => [bill.ref, bill]))
  for (const payment of payments) {
    for (const allocation of payment.alloc) {
      const bill = byRef.get(allocation.bill)
      if (!bill) continue
      bill.pays.push({ p: payment, amount: allocation.amount })
      if (payment.reversed) continue
      const state = payment.cheque ? payment.cheque.status : 'Cash'
      if (state === 'Bounced') { bill.bounced = true; continue }
      bill.paid += allocation.amount
      if (state === 'Cash' || state === 'Cleared') bill.cleared += allocation.amount
      else bill.clearing += allocation.amount
    }
  }
  for (const note of creditNotes) {
    const bill = byRef.get(note.bill)
    if (!bill) continue
    bill.notes.push(note)
    if (!note.cancelled) bill.credited += note.amount
  }
  for (const bill of bills) {
    // BR-1: amount less active allocations less active credit notes.
    bill.balance = bill.cancelled ? 0 : Math.max(0, bill.amount - bill.paid - bill.credited)
    bill.late = daysBetween(today, bill.due)
    bill.status = bill.cancelled ? 'Cancelled'
      : bill.balance <= 0 ? 'Paid'
      : bill.late > 0 ? 'Overdue'
      : bill.paid + bill.credited > 0 ? 'Partly paid' : 'Pending'
  }
  return { customers, bills, payments, creditNotes }
}

export const inCompany = (company: string) => (item: { company: string }) => !company || item.company === company
export const dealsWith = (customer: Customer, company: string) => !company || customer.companies.includes(company)
export const sumBalance = (bills: Bill[]) => bills.reduce((total, bill) => total + bill.balance, 0)

/** Ageing buckets by days past the due date: not yet due, 1–30, 31–60, 61–90, over 90. */
export function ageBuckets(bills: Bill[]) {
  const buckets = [0, 0, 0, 0, 0]
  for (const bill of bills) {
    if (bill.balance <= 0) continue
    const late = bill.late
    buckets[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4] += bill.balance
  }
  return buckets
}

/** Outstanding figures for one shop, in the selected company and across all companies. */
export function customerStats(ledger: Ledger, customer: Customer, company: string) {
  const bills = ledger.bills.filter((bill) => bill.customer === customer.id && inCompany(company)(bill))
  const open = bills.filter((bill) => bill.balance > 0)
  const out = sumBalance(open)
  const overdue = sumBalance(open.filter((bill) => bill.status === 'Overdue'))
  const all = sumBalance(ledger.bills.filter((bill) => bill.customer === customer.id && bill.balance > 0))
  const oldest = open.filter((bill) => bill.late > 0).reduce((max, bill) => Math.max(max, bill.late), 0)
  return { bills, open, out, overdue, all, oldest }
}

/** Credit limit used, as a whole percentage. 0 when the shop has no limit. */
export const limitUsed = (owed: number, limit: number) => (limit ? Math.round(owed / limit * 100) : 0)

/** Applies an amount to the ticked bills, oldest first (UX-6). */
export function allocate(openBills: Bill[], ticked: Set<string>, amount: number) {
  let left = amount
  const plan: { bill: string; amount: number }[] = []
  for (const bill of openBills) {
    if (!ticked.has(bill.ref)) continue
    const applied = Math.min(left, bill.balance)
    if (applied > 0) { plan.push({ bill: bill.ref, amount: applied }); left -= applied }
  }
  return { plan, left }
}

export const chequeLengthDigits = 6

/** BR-7: digits only, exactly the set length (6 by default); spaces stripped, leading zeros kept. */
export function normalizeChequeNumber(value: string, length = chequeLengthDigits) {
  const digits = value.replace(/\s+/g, '')
  return new RegExp(`^\\d{${length}}$`).test(digits) ? digits : null
}

/** BR-1: a payment counts unless it was reversed or its cheque bounced. */
export function isActive(payment: Payment) {
  return !payment.reversed && payment.cheque?.status !== 'Bounced'
}

/** FR-34: the part of a payment not applied to any bill. */
export function unapplied(payment: Payment) {
  return payment.amount - payment.alloc.reduce((total, item) => total + item.amount, 0)
}

/** FR-34: a shop's credit with one company, from its active payments. */
export function shopCredit(payments: Payment[], customer: string, company: string) {
  return payments.filter((payment) => payment.customer === customer && payment.company === company && isActive(payment))
    .reduce((total, payment) => total + unapplied(payment), 0)
}

/** BR-7: the latest earlier payment with the same bank and cheque number, if any. */
export function earlierCheque(payments: Payment[], no: string, bank: string) {
  return payments.filter((payment) => payment.cheque?.no === no && payment.cheque.bank === bank && !payment.reversed).at(-1)
}

/** BR-7 warnings the clerk can accept: duplicate, stale (over 6 months old), post-dated over 90 days. */
export function chequeWarnings(payments: Payment[], no: string, bank: string, chequeDate: string, today: string) {
  const warnings: ('duplicate' | 'stale' | 'farFuture')[] = []
  if (payments.some((payment) => payment.cheque?.no === no && payment.cheque.bank === bank)) warnings.push('duplicate')
  if (chequeDate < addMonths(today, -6)) warnings.push('stale')
  if (daysBetween(chequeDate, today) > 90) warnings.push('farFuture')
  return warnings
}

function addMonths(isoDate: string, months: number) {
  const date = new Date(isoDate + 'T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + months)
  return date.toISOString().slice(0, 10)
}

export function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()
}
