import type { Catalog } from '../domain/catalog'
import { compute, type Bill, type BillFields, type BillRecord, type BillStatus, type ChequeStatus, type CreditNote, type Customer, type Ledger, type Payment } from '../domain/model'
import type { ServerPayment, Snapshot } from './dashboard'

/** A bill with its sums worked out by the database (bill_rows_json, migration 202612110001). */
export type ServerBillRow = {
  reference: string; billNo: string | null; customerId: number | null; shop: string; company: string
  billDate: string; dueDate: string; amount: number; cancelled: { on: string; reason: string } | null
  paid: number; cleared: number; clearing: number; bounced: boolean; credited: number; balance: number; late: number; status: BillStatus
}

/** Shops from the catalog, with company names in place of ids. */
export function customersFromCatalog(catalog: Catalog): Customer[] {
  const companyName = new Map(catalog.companies.map((company) => [company.id, company.name]))
  return catalog.customers.map((customer) => ({
    id: String(customer.id), name: customer.shop, town: customer.town, owner: customer.ownerName || '—',
    phone: customer.phone || '—', route: customer.route, limit: customer.creditLimit, days: customer.creditPeriod,
    companies: customer.companyIds.map((id) => companyName.get(id) ?? '').filter(Boolean),
    blacklist: customer.blacklist ? {
      reason: customer.blacklist.reason, on: customer.blacklist.on,
      companies: customer.blacklist.companyIds.length ? customer.blacklist.companyIds.map((id) => companyName.get(id) ?? '').filter(Boolean) : undefined,
    } : undefined,
  }))
}

const chequeStates: Record<string, ChequeStatus> = { in_hand: 'Received', deposited: 'Deposited', cleared: 'Cleared', bounced: 'Bounced' }
const shopKey = (shop: string) => 'shop:' + shop

/** One payment as the screens use it. billOf fills in the shop and company of payments recorded before they were stored. */
export function paymentFromServer(payment: ServerPayment, billOf?: (ref: string) => { customer: string; company: string } | undefined): Payment {
  const first = billOf?.(payment.allocations[0]?.bill ?? '')
  const cheque = payment.cheque
  return {
    id: payment.reference, date: payment.receivedOn,
    customer: payment.customerId ? String(payment.customerId) : first?.customer ?? '',
    company: payment.company ?? first?.company ?? '',
    method: payment.method === 'cash' ? 'Cash' : 'Cheque', amount: payment.amount,
    alloc: payment.allocations.map((item) => (item.billNo ? { bill: item.bill, amount: item.amount, no: item.billNo } : { bill: item.bill, amount: item.amount })),
    cheque: cheque ? {
      no: cheque.no, bank: cheque.bank, date: cheque.date, status: chequeStates[payment.state] ?? 'Received',
      deposited: cheque.depositedOn ?? undefined, cleared: cheque.clearedOn ?? undefined, bounced: cheque.bouncedOn ?? undefined,
      reason: cheque.bounceReason ?? undefined, branch: cheque.branch ?? undefined, redepositOf: cheque.redepositOf ?? undefined,
      ...(cheque.redepositedAs ? { redepositedAs: cheque.redepositedAs } : {}),
    } : payment.method === 'cheque' ? { no: '', bank: '', date: '', status: chequeStates[payment.state] ?? 'Received' } : undefined,
    reversed: payment.reversed ?? undefined,
    ...(payment.opening ? { opening: true as const } : {}),
  }
}

/** A bill from a list, with the sums the database worked out. Its payments and credit notes are not loaded. */
export function billFromRow(row: ServerBillRow): Bill {
  return {
    ref: row.reference, no: row.billNo ?? row.reference, company: row.company,
    customer: row.customerId ? String(row.customerId) : shopKey(row.shop),
    date: row.billDate, due: row.dueDate, amount: row.amount, cancelled: row.cancelled ?? undefined,
    paid: row.paid, cleared: row.cleared, clearing: row.clearing, bounced: row.bounced, pays: [], credited: row.credited, notes: [],
    balance: row.balance, late: row.late, status: row.status,
  }
}

/** Some bills with all their payments and credit notes, worked out with the screen model (compute). */
export function ledgerFromSnapshot(snapshot: Snapshot, shops: Customer[], today: string) {
  const customers = [...shops]
  // Bills entered before shops were registered carry only a shop name.
  for (const bill of snapshot.bills) {
    if (bill.customerId || customers.some((customer) => customer.id === shopKey(bill.shop))) continue
    customers.push({ id: shopKey(bill.shop), name: bill.shop, town: '', owner: '—', phone: '—', route: '', limit: 0, days: 0, companies: [bill.company] })
  }
  const fields = (value: NonNullable<Snapshot['corrections']>[number]['before']): BillFields => ({
    no: value.billNo ?? '', date: value.billDate ?? '', amount: value.amount, days: value.creditPeriod ?? 0,
  })
  const corrections = new Map<string, BillRecord['corrections']>()
  for (const item of snapshot.corrections ?? []) {
    corrections.set(item.bill, [...(corrections.get(item.bill) ?? []), { on: item.on, reason: item.reason ?? '', before: fields(item.before), after: fields(item.after) }])
  }
  const restored = new Map<string, NonNullable<BillRecord['restored']>>()
  for (const item of snapshot.restorations ?? []) {
    restored.set(item.bill, [...(restored.get(item.bill) ?? []),
      { cancelledOn: item.cancelledOn, cancelReason: item.cancelReason ?? '', on: item.on, reason: item.reason ?? '', amount: item.amount }])
  }
  const records: BillRecord[] = snapshot.bills.map((bill) => ({
    ref: bill.reference, no: bill.billNo ?? bill.reference, company: bill.company,
    customer: bill.customerId ? String(bill.customerId) : shopKey(bill.shop),
    date: bill.billDate, due: bill.dueDate, amount: bill.amount,
    cancelled: bill.cancelled ?? undefined,
    corrections: corrections.get(bill.reference),
    restored: restored.get(bill.reference),
  }))
  const billOf = new Map(records.map((bill) => [bill.ref, bill]))
  const grouped = new Map<string, Payment>()
  if (snapshot.payments) {
    // Since migration 202612090001 the server sends whole payments, with cheque details and reversals.
    for (const payment of snapshot.payments) grouped.set(payment.reference, paymentFromServer(payment, (ref) => billOf.get(ref)))
  } else {
    // Older servers: put the pieces of one payment (one per bill) back together, keyed by its reference.
    snapshot.allocations.forEach((allocation, index) => {
      const key = allocation.paymentReference ?? `A${index + 1}`
      const piece = { bill: allocation.billReference, amount: allocation.amount }
      const existing = grouped.get(key)
      if (existing) {
        existing.amount += allocation.amount
        existing.alloc.push(piece)
        return
      }
      const bill = billOf.get(allocation.billReference)
      grouped.set(key, {
        id: key, date: allocation.receivedOn ?? null, customer: bill?.customer ?? '', company: bill?.company ?? '',
        method: allocation.state === 'cash' ? 'Cash' : 'Cheque', amount: allocation.amount, alloc: [piece],
        cheque: allocation.state === 'cash' ? undefined : { no: '', bank: '', date: '', status: chequeStates[allocation.state] },
      })
    })
  }
  const creditNotes: CreditNote[] = (snapshot.creditNotes ?? []).map((note) => ({
    id: note.reference, bill: note.bill, amount: note.amount, reason: note.reason, date: note.issuedOn, cancelled: note.cancelled ?? undefined,
  }))
  return { ledger: compute(customers, records, [...grouped.values()], today, creditNotes) as Ledger, records }
}

/** The whole ledger from the old dashboard function (credit_book_dashboard) and the catalog. */
export function ledgerFromServer(snapshot: Snapshot, catalog: Catalog, today: string) {
  return ledgerFromSnapshot(snapshot, customersFromCatalog(catalog), today)
}
