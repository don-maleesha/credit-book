import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { demoBanks, demoCompanies } from './demoData'
import { sriLankaDate } from './ledger'
import { addDays, compute, type BillRecord, type ChequeStatus, type Customer, type Ledger, type Payment } from './model'
import type { Catalog } from './catalog'
import type { Snapshot } from './supabase'

export type NewBill = { customer: string; company: string; no: string; amount: number; date: string; days: number }
export type NewCustomer = Omit<Customer, 'id' | 'blacklist'>
/** FR-32: no companies means the whole shop. */
export type BlacklistInput = { reason: string; companies: string[] }
export type NewPayment = {
  requestKey: string
  customer: string
  company: string
  method: 'Cash' | 'Cheque'
  amount: number
  date: string
  alloc: { bill: string; amount: number }[]
  cheque?: { no: string; bank: string; date: string }
}

/** What the signed-in user (or the demo) can do. Actions that are not allowed are hidden, not disabled. */
export type Abilities = { cheques: boolean; cancelBill: boolean }

export type Store = {
  demo: boolean
  today: string
  distributor: string
  user: { name: string; isOwner: boolean }
  companies: string[]
  banks: string[]
  routes: string[]
  ledger: Ledger
  can: Abilities
  /** The system reference the next bill will get (shown as "assigned on save"). */
  nextRef: string
  addBill(input: NewBill): Promise<string>
  addCustomer(input: NewCustomer): Promise<string>
  updateCustomer(id: string, input: NewCustomer): Promise<void>
  /** Owner only. null removes the blacklist. */
  setBlacklist(id: string, input: BlacklistInput | null): Promise<void>
  recordPayment(input: NewPayment): Promise<void>
  setCheque(paymentId: string, to: ChequeStatus, reason?: string): Promise<void>
  cancelBill(ref: string, reason: string): Promise<void>
  reset?(): void
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ store, children }: { store: Store; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

export function useStore() {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore must be used inside StoreProvider')
  return store
}

function nextReference(bills: { ref: string }[]) {
  const last = bills.reduce((max, bill) => Math.max(max, Number(bill.ref.replace(/\D/g, '')) || 0), 0)
  return 'BL-' + String(last + 1).padStart(6, '0')
}

type DemoState = { customers: Customer[]; bills: BillRecord[]; payments: Payment[]; nextPayment: number }

/** Test mode starts empty: add customers, bills and payments to try the whole flow. */
function emptyState(): DemoState {
  return { customers: [], bills: [], payments: [], nextPayment: 1 }
}

/** In-memory test store with no data. Changes last until the page reloads. */
export function useDemoStore(): Store {
  const [state, setState] = useState(emptyState)
  const today = sriLankaDate(new Date())

  return useMemo<Store>(() => {
    const ledger = compute(state.customers, state.bills, state.payments, today)
    return {
      demo: true, today, distributor: '',
      user: { name: 'Test mode', isOwner: true },
      companies: demoCompanies, banks: demoBanks, routes: [...new Set(state.customers.map((customer) => customer.route).filter(Boolean))], ledger,
      can: { cheques: true, cancelBill: true },
      nextRef: nextReference(state.bills),
      async addBill(input) {
        const ref = nextReference(state.bills)
        const bill: BillRecord = { ref, no: input.no, company: input.company, customer: input.customer, date: input.date, due: addDays(input.date, input.days), amount: input.amount }
        setState((current) => ({ ...current, bills: [...current.bills, bill] }))
        return ref
      },
      async addCustomer(input) {
        const id = 'C' + String(state.customers.length + 1).padStart(2, '0')
        setState((current) => ({ ...current, customers: [...current.customers, { ...input, id }] }))
        return id
      },
      async updateCustomer(id, input) {
        setState((current) => ({ ...current, customers: current.customers.map((customer) => (customer.id === id ? { ...customer, ...input } : customer)) }))
      },
      async setBlacklist(id, input) {
        setState((current) => ({
          ...current,
          customers: current.customers.map((customer) => {
            if (customer.id !== id) return customer
            if (!input) return { ...customer, blacklist: undefined }
            return { ...customer, blacklist: { reason: input.reason, companies: input.companies.length ? input.companies : undefined, on: today } }
          }),
        }))
      },
      async recordPayment(input) {
        setState((current) => {
          const payment: Payment = {
            id: 'P' + String(current.nextPayment).padStart(3, '0'), date: input.date, customer: input.customer, company: input.company,
            method: input.method, amount: input.alloc.reduce((total, a) => total + a.amount, 0), alloc: input.alloc,
            cheque: input.cheque && { ...input.cheque, status: 'Received' },
          }
          return { ...current, payments: [...current.payments, payment], nextPayment: current.nextPayment + 1 }
        })
      },
      async setCheque(paymentId, to, reason) {
        setState((current) => ({
          ...current,
          payments: current.payments.map((payment) => {
            if (payment.id !== paymentId || !payment.cheque) return payment
            const cheque = { ...payment.cheque, status: to }
            if (to === 'Deposited') cheque.deposited = today
            if (to === 'Cleared') cheque.cleared = today
            if (to === 'Bounced') { cheque.bounced = today; cheque.reason = reason ?? 'Refer to drawer' }
            return { ...payment, cheque }
          }),
        }))
      },
      async cancelBill(ref, reason) {
        setState((current) => ({ ...current, bills: current.bills.map((bill) => (bill.ref === ref ? { ...bill, cancelled: { reason, on: today } } : bill)) }))
      },
      reset() { setState(emptyState()) },
    }
  }, [state, today])
}

/**
 * Maps the server's dashboard and catalog to the screen model. The server sends each payment's
 * reference and received date, but no cheque details yet (step 7), so those stay empty and cheque actions are hidden.
 */
export function ledgerFromServer(snapshot: Snapshot, catalog: Catalog, today: string) {
  const companyName = new Map(catalog.companies.map((company) => [company.id, company.name]))
  const customers: Customer[] = catalog.customers.map((customer) => ({
    id: String(customer.id), name: customer.shop, town: customer.town, owner: customer.ownerName || '—',
    phone: customer.phone || '—', route: customer.route, limit: customer.creditLimit, days: customer.creditPeriod,
    companies: customer.companyIds.map((id) => companyName.get(id) ?? '').filter(Boolean),
    blacklist: customer.blacklist ? {
      reason: customer.blacklist.reason, on: customer.blacklist.on,
      companies: customer.blacklist.companyIds.length ? customer.blacklist.companyIds.map((id) => companyName.get(id) ?? '').filter(Boolean) : undefined,
    } : undefined,
  }))
  // Bills entered before shops were registered carry only a shop name.
  for (const bill of snapshot.bills) {
    if (bill.customerId || customers.some((customer) => customer.id === 'shop:' + bill.shop)) continue
    customers.push({ id: 'shop:' + bill.shop, name: bill.shop, town: '', owner: '—', phone: '—', route: '', limit: 0, days: 0, companies: [bill.company] })
  }
  const bills: BillRecord[] = snapshot.bills.map((bill) => ({
    ref: bill.reference, no: bill.billNo ?? bill.reference, company: bill.company,
    customer: bill.customerId ? String(bill.customerId) : 'shop:' + bill.shop,
    date: bill.billDate, due: bill.dueDate, amount: bill.amount,
  }))
  const customerOf = new Map(bills.map((bill) => [bill.ref, bill]))
  const states: Record<string, ChequeStatus> = { in_hand: 'Received', deposited: 'Deposited', cleared: 'Cleared', bounced: 'Bounced' }
  // Put the pieces of one payment (one per bill) back together, keyed by its reference.
  const grouped = new Map<string, Payment>()
  snapshot.allocations.forEach((allocation, index) => {
    const key = allocation.paymentReference ?? `A${index + 1}`
    const piece = { bill: allocation.billReference, amount: allocation.amount }
    const existing = grouped.get(key)
    if (existing) {
      existing.amount += allocation.amount
      existing.alloc.push(piece)
      return
    }
    const bill = customerOf.get(allocation.billReference)
    grouped.set(key, {
      id: key, date: allocation.receivedOn ?? null, customer: bill?.customer ?? '', company: bill?.company ?? '',
      method: allocation.state === 'cash' ? 'Cash' : 'Cheque', amount: allocation.amount, alloc: [piece],
      cheque: allocation.state === 'cash' ? undefined : { no: '', bank: '', date: '', status: states[allocation.state] },
    })
  })
  const payments = [...grouped.values()]
  return { ledger: compute(customers, bills, payments, today), records: bills }
}

export { nextReference }
