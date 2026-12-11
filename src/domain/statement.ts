// FR-40: a shop's statement as lines with a running balance, worked out from a ledger. The database
// works out the same lines in credit_book_statement (migration 202612150001), a page at a time;
// test mode uses this, and the database tests check the two give the same answer.
import { inCompany, type Ledger } from './model'

export type StatementKind = 'bill' | 'creditNote' | 'noteCancelled' | 'billCancelled' | 'billRestored' | 'payment' | 'reversal' | 'returned'
export type StatementLine = {
  /** null for a line with no date (a payment recorded before payments had dates). */
  date: string | null
  kind: StatementKind
  /** The bill, credit note or payment the line is about. */
  id: string
  /** The bill a bill or credit-note line belongs to, and its printed number. */
  bill: string | null
  billNo: string | null
  company: string
  reason: string | null
  debit: number
  credit: number
  /** Cancelled bills and notes and reversed payments stay on the statement, struck through. */
  struck: boolean
  balance: number
  chequeNo: string | null
  bank: string | null
  /** For a payment: the printed numbers of the bills it was put on. */
  bills: string[]
  /** FR-47: paid before Credit Book. */
  opening: boolean
  /** A cheque not yet cleared, counted as paid. */
  uncleared: boolean
}
export type StatementQuery = { customer: string; company: string; from: string; to: string; offset: number; limit: number }
export type StatementPage = {
  /** Lines in the date range. */
  count: number
  /** Balance brought forward from before the From date (0 without one). */
  opening: number
  /** Balance at the To date, or today. */
  closing: number
  /** That balance counts a cheque not yet cleared as paid. */
  uncleared: boolean
  rows: StatementLine[]
}

// In date order; on one day bills (step 0), then payments and credit notes (1), then what follows
// them (2: cancelled, restored, reversed, returned). Then bills before notes before payments, by
// reference, and a bill's cancels and restores in the order they happened (seq).
type Draft = Omit<StatementLine, 'balance'> & { step: number; group: number; seq: number }
const codeOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function statementPage(ledger: Ledger, query: StatementQuery): StatementPage {
  const lines: Draft[] = []
  const blank = { bill: null, billNo: null, reason: null, debit: 0, credit: 0, struck: false, chequeNo: null, bank: null, bills: [] as string[], opening: false, uncleared: false }
  const billNo = new Map(ledger.bills.map((bill) => [bill.ref, bill]))
  for (const bill of ledger.bills.filter((item) => item.customer === query.customer && inCompany(query.company)(item))) {
    const of = { bill: bill.ref, billNo: bill.no, company: bill.company }
    lines.push({ ...blank, ...of, date: bill.date, step: 0, group: 0, seq: 0, id: bill.ref, kind: 'bill', debit: bill.amount, struck: Boolean(bill.cancelled) })
    // A cancel the owner undid stays on the statement, followed by the restore.
    for (const [index, item] of (bill.restored ?? []).entries()) {
      const at = { ...blank, ...of, step: 2, group: 0, id: bill.ref }
      lines.push({ ...at, date: item.cancelledOn, seq: 2 * (index + 1), kind: 'billCancelled', reason: item.cancelReason, credit: item.amount })
      lines.push({ ...at, date: item.on, seq: 2 * (index + 1) + 1, kind: 'billRestored', reason: item.reason, debit: item.amount })
    }
    for (const note of bill.notes) {
      lines.push({ ...blank, ...of, date: note.date, step: 1, group: 1, seq: 0, id: note.id, kind: 'creditNote', reason: note.reason, credit: note.amount, struck: Boolean(note.cancelled) })
      if (note.cancelled) lines.push({ ...blank, ...of, date: note.cancelled.on, step: 2, group: 1, seq: 0, id: note.id, kind: 'noteCancelled', reason: note.cancelled.reason, debit: note.amount })
    }
    if (bill.cancelled) lines.push({ ...blank, ...of, date: bill.cancelled.on, step: 2, group: 0, seq: 1_000_000, id: bill.ref, kind: 'billCancelled', reason: bill.cancelled.reason, credit: bill.amount })
  }
  const payments = ledger.payments.filter((payment) => payment.customer === query.customer && inCompany(query.company)(payment))
  for (const payment of payments) {
    const cheque = payment.cheque
    const of = { company: payment.company, chequeNo: cheque?.no || null, bank: cheque?.bank || null }
    const sorted = [...payment.alloc].sort((a, b) => codeOrder(a.bill, b.bill))
    // An opening payment has no date of its own: it sits under the bill it was paid on.
    const date = payment.opening ? billNo.get(sorted[0]?.bill ?? '')?.date ?? null : payment.date
    lines.push({
      ...blank, ...of, date, step: 1, group: 2, seq: 0, id: payment.id, kind: 'payment', credit: payment.amount, struck: Boolean(payment.reversed),
      bills: sorted.map((item) => billNo.get(item.bill)?.no ?? item.no ?? item.bill), opening: Boolean(payment.opening),
      uncleared: Boolean(cheque && !payment.reversed && (cheque.status === 'Received' || cheque.status === 'Deposited')),
    })
    if (payment.reversed && cheque?.status !== 'Bounced') {
      lines.push({ ...blank, ...of, date: payment.reversed.on, step: 2, group: 2, seq: 0, id: payment.id, kind: 'reversal', reason: payment.reversed.reason, debit: payment.amount })
    }
    if (cheque?.status === 'Bounced') {
      lines.push({ ...blank, ...of, date: cheque.bounced ?? null, step: 2, group: 2, seq: 0, id: payment.id, kind: 'returned', reason: cheque.reason ?? null, debit: payment.amount })
    }
  }
  lines.sort((a, b) => codeOrder(a.date ?? '', b.date ?? '') || a.step - b.step || a.group - b.group || codeOrder(a.id, b.id) || a.seq - b.seq)

  let balance = 0
  const all: StatementLine[] = lines.map(({ step: _step, group: _group, seq: _seq, ...line }) => ({ ...line, balance: balance += line.debit - line.credit }))
  const at = (line: StatementLine) => line.date ?? ''
  const before = query.from ? all.filter((line) => at(line) < query.from) : []
  const upTo = query.to ? all.filter((line) => at(line) <= query.to) : all
  const shown = all.filter((line) => (!query.from || at(line) >= query.from) && (!query.to || at(line) <= query.to))
  return {
    count: shown.length,
    opening: before.at(-1)?.balance ?? 0,
    closing: upTo.at(-1)?.balance ?? 0,
    uncleared: payments.some((payment) => payment.cheque && !payment.reversed && (payment.cheque.status === 'Received' || payment.cheque.status === 'Deposited')
      && (!query.to || (payment.date ?? '') <= query.to)),
    rows: shown.slice(query.offset, query.offset + query.limit),
  }
}
