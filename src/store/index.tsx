import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { demoBanks, demoCompanies } from './demoData'
import { formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { sriLankaDate } from '../domain/ledger'
import { addDays, compute, daysBetween, isActive, unapplied, type BillFields, type BillRecord, type Cheque, type ChequeStatus, type CreditNote, type Customer, type Payment } from '../domain/model'
import { ledgerQueries, type Queries } from '../domain/queries'
import type { OpeningPlan, OpeningResult } from '../domain/opening'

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
  cheque?: { no: string; bank: string; branch?: string; date: string; redepositOf?: string }
}

/** One row of Settings > Companies. Inactive companies are listed too; they are hidden everywhere else. */
export type CompanyRow = { id: string; name: string; prefix: string; active: boolean; shops: number; openBills: number }
/** FR-31, owner only. Companies are never deleted. */
export type CompanyAdmin = {
  list(): Promise<CompanyRow[]>
  add(name: string, prefix: string): Promise<void>
  update(id: string, name: string, prefix: string): Promise<void>
  /** Every company id, in the order wanted. */
  reorder(ids: string[]): Promise<void>
  setActive(id: string, active: boolean): Promise<void>
}

/** One row of Settings > Banks. */
export type BankRow = { id: string; name: string; active: boolean; cheques: number }
/** Owner only. Banks are never deleted; an inactive bank is hidden from the payment form. */
export type BankAdmin = {
  list(): Promise<BankRow[]>
  add(name: string): Promise<void>
  update(id: string, name: string): Promise<void>
  setActive(id: string, active: boolean): Promise<void>
}

/** One row of Settings > Users. signIn is the username, or the email of an account without one. */
export type UserRow = { id: string; name: string; signIn: string; role: 'owner' | 'clerk'; active: boolean; isYou: boolean }
/** FR-28 and FR-29, owner only. Users are never deleted; a username is fixed once created. */
export type UserAdmin = {
  list(): Promise<UserRow[]>
  add(user: { name: string; username: string; role: UserRow['role']; password: string }): Promise<void>
  update(id: string, name: string, role: UserRow['role']): Promise<void>
  setActive(id: string, active: boolean): Promise<void>
  resetPassword(id: string, password: string): Promise<void>
}

/** What the signed-in user (or the demo) can do. Actions that are not allowed are hidden, not disabled. */
export type Abilities = { cheques: boolean; cancelBill: boolean }

export type Store = {
  demo: boolean
  today: string
  distributor: string
  user: { name: string; isOwner: boolean }
  companies: string[]
  /** Active banks, for the cheque form. */
  banks: string[]
  /** BR-7: digits in a cheque number (a setting, 6 by default). */
  chequeLength: number
  routes: string[]
  /** Every shop (FR-6). Bills and payments are asked for screen by screen through queries (NFR-1). */
  customers: Customer[]
  queries: Queries
  /** Answers already asked for since the last change, so two parts of a screen share one request. */
  cache: Map<string, Promise<unknown>>
  can: Abilities
  /** The system reference the next bill will get (shown as "assigned on save"). */
  nextRef: string
  addBill(input: NewBill): Promise<string>
  addCustomer(input: NewCustomer): Promise<string>
  updateCustomer(id: string, input: NewCustomer): Promise<void>
  /** Owner only. null removes the blacklist. */
  setBlacklist(id: string, input: BlacklistInput | null): Promise<void>
  recordPayment(input: NewPayment): Promise<void>
  /** FR-34: applies the shop's credit with a company to its open bills. Returns the amount applied. */
  applyCredit(customer: string, company: string): Promise<number>
  /** FR-35, owner only. */
  reversePayment(paymentId: string, reason: string): Promise<void>
  setCheque(paymentId: string, to: ChequeStatus, reason?: string): Promise<void>
  /** FR-37, owner only: undoes the last status change. */
  undoCheque(paymentId: string, reason: string): Promise<void>
  /** FR-17, owner only: once its payments are reversed and its credit notes cancelled. */
  cancelBill(ref: string, reason: string): Promise<void>
  /** Owner only: a bill cancelled by mistake is owed again. The cancel stays in its history. */
  restoreBill(ref: string, reason: string): Promise<void>
  /** FR-17, BR-5, owner only. */
  correctBill(ref: string, fields: BillFields, reason: string): Promise<void>
  /** FR-33: owner or clerk, up to the balance. Returns the CN- reference. */
  addCreditNote(bill: string, amount: number, reason: string, date: string): Promise<string>
  /** BR-6, owner only. */
  cancelCreditNote(id: string, reason: string): Promise<void>
  companyAdmin: CompanyAdmin
  bankAdmin: BankAdmin
  /** Null in test mode, where nobody signs in. */
  userAdmin: UserAdmin | null
  /** FR-29: your own password. Null in test mode. */
  changePassword: ((current: string, next: string) => Promise<void>) | null
  /** FR-47, owner only: shops, open bills, opening payments and cheques from the template, all or nothing. */
  importOpening(fileName: string, plan: OpeningPlan): Promise<OpeningResult>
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

type DemoCompany = { id: string; name: string; prefix: string; active: boolean }
type DemoBank = { id: string; name: string; active: boolean }
type DemoState = {
  companies: DemoCompany[]; banks: DemoBank[]; customers: Customer[]; bills: BillRecord[]; payments: Payment[]; nextPayment: number
  /** Earlier states of each cheque, newest last, so the owner can undo (FR-37). */
  chequeTrail: Record<string, Cheque[]>
  creditNotes: CreditNote[]
}

/** Test mode starts empty: add customers, bills and payments to try the whole flow. */
function emptyState(): DemoState {
  const prefixes = ['RG', 'WP', 'PR', 'SM']
  return {
    companies: demoCompanies.map((name, index) => ({ id: String(index + 1), name, prefix: prefixes[index] ?? name.slice(0, 2).toUpperCase(), active: true })),
    banks: demoBanks.map((name, index) => ({ id: String(index + 1), name, active: true })),
    customers: [], bills: [], payments: [], nextPayment: 1, chequeTrail: {}, creditNotes: [],
  }
}

/** In-memory test store with no data. Changes last until the page reloads. */
export function useDemoStore(): Store {
  const [state, setState] = useState(emptyState)
  const today = sriLankaDate(new Date())

  return useMemo<Store>(() => {
    const ledger = compute(state.customers, state.bills, state.payments, today, state.creditNotes)
    return {
      demo: true, today, distributor: '',
      user: { name: 'Test mode', isOwner: true },
      companies: state.companies.filter((company) => company.active).map((company) => company.name),
      banks: state.banks.filter((bank) => bank.active).map((bank) => bank.name), chequeLength: 6, routes: [...new Set(state.customers.map((customer) => customer.route).filter(Boolean))],
      customers: state.customers, queries: ledgerQueries(ledger, today), cache: new Map(),
      can: { cheques: true, cancelBill: true },
      nextRef: nextReference(state.bills),
      async addBill(input) {
        const existing = state.bills.find((bill) => bill.company === input.company && bill.no.toLowerCase() === input.no.toLowerCase())
        if (existing) throw new Error(en.newBill.duplicate(input.no, input.company, existing.ref))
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
            id: 'RC-' + String(current.nextPayment).padStart(6, '0'), date: input.date, customer: input.customer, company: input.company,
            method: input.method, amount: input.amount, alloc: input.alloc,
            cheque: input.cheque && { ...input.cheque, branch: input.cheque.branch || undefined, status: 'Received' },
          }
          return { ...current, payments: [...current.payments, payment], nextPayment: current.nextPayment + 1 }
        })
      },
      async applyCredit(customer, company) {
        const open = ledger.bills.filter((bill) => bill.customer === customer && bill.company === company && !bill.cancelled && bill.balance > 0)
          .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ref < b.ref ? -1 : 1)).map((bill) => ({ ref: bill.ref, left: bill.balance }))
        const added = new Map<string, { bill: string; amount: number }[]>()
        let total = 0
        for (const payment of ledger.payments.filter((item) => item.customer === customer && item.company === company && isActive(item))) {
          let credit = unapplied(payment)
          for (const bill of open) {
            const amount = Math.min(credit, bill.left)
            if (amount <= 0) continue
            added.set(payment.id, [...(added.get(payment.id) ?? []), { bill: bill.ref, amount }])
            bill.left -= amount
            credit -= amount
            total += amount
          }
        }
        if (!total) throw new Error(en.customer.noCredit)
        setState((current) => ({
          ...current,
          payments: current.payments.map((payment) => {
            const extra = added.get(payment.id)
            if (!extra) return payment
            const alloc = [...payment.alloc]
            for (const item of extra) {
              const index = alloc.findIndex((other) => other.bill === item.bill)
              if (index >= 0) alloc[index] = { ...alloc[index], amount: alloc[index].amount + item.amount }
              else alloc.push(item)
            }
            return { ...payment, alloc }
          }),
        }))
        return total
      },
      async reversePayment(paymentId, reason) {
        const payment = state.payments.find((item) => item.id === paymentId)
        if (!payment) throw new Error(en.forms.failed)
        if (payment.reversed) throw new Error(en.reverse.already)
        setState((current) => ({ ...current, payments: current.payments.map((item) => (item.id === paymentId ? { ...item, reversed: { reason, on: today } } : item)) }))
      },
      async setCheque(paymentId, to, reason) {
        const payment = state.payments.find((item) => item.id === paymentId)
        const cheque = payment?.cheque
        if (!payment || !cheque || payment.reversed) throw new Error(en.forms.failed)
        const from = cheque.status
        const allowed = (from === 'Received' && to === 'Deposited') || (from === 'Deposited' && (to === 'Cleared' || to === 'Bounced'))
        if (!allowed) throw new Error(en.cheques.notAllowed(from, to))
        if (to === 'Deposited' && daysBetween(cheque.date, today) > 0) throw new Error(en.cheques.notBeforeDate)
        const next: Cheque = { ...cheque, status: to }
        if (to === 'Deposited') next.deposited = today
        if (to === 'Cleared') next.cleared = today
        if (to === 'Bounced') { next.bounced = today; next.reason = reason ?? '' }
        setState((current) => ({
          ...current,
          payments: current.payments.map((item) => (item.id === paymentId ? { ...item, cheque: next } : item)),
          chequeTrail: { ...current.chequeTrail, [paymentId]: [...(current.chequeTrail[paymentId] ?? []), cheque] },
        }))
      },
      async undoCheque(paymentId, _reason) {
        const payment = ledger.payments.find((item) => item.id === paymentId)
        const trail = state.chequeTrail[paymentId] ?? []
        const previous = trail.at(-1)
        if (!payment?.cheque || payment.reversed || !previous) throw new Error(en.cheques.nothingToUndo)
        if (payment.cheque.status === 'Bounced') {
          const again = ledger.payments.find((item) => item.cheque?.redepositOf === paymentId && !item.reversed)
          if (again) throw new Error(en.cheques.redeposited(again.id))
          const full = payment.alloc.some((item) => (ledger.bills.find((bill) => bill.ref === item.bill)?.balance ?? 0) < item.amount)
          if (full) throw new Error(en.cheques.paidSince)
        }
        setState((current) => ({
          ...current,
          payments: current.payments.map((item) => (item.id === paymentId ? { ...item, cheque: previous } : item)),
          chequeTrail: { ...current.chequeTrail, [paymentId]: trail.slice(0, -1) },
        }))
      },
      async cancelBill(ref, reason) {
        const bill = ledger.bills.find((item) => item.ref === ref)
        if (!bill || bill.cancelled) throw new Error(en.bill.alreadyCancelled)
        if (bill.paid) throw new Error(en.bill.reverseFirst)
        if (bill.credited) throw new Error(en.bill.cancelNotesFirst)
        setState((current) => ({ ...current, bills: current.bills.map((item) => (item.ref === ref ? { ...item, cancelled: { reason, on: today } } : item)) }))
      },
      async restoreBill(ref, reason) {
        const bill = state.bills.find((item) => item.ref === ref)
        const cancelled = bill?.cancelled
        if (!bill || !cancelled) throw new Error(en.bill.notCancelled)
        setState((current) => ({
          ...current,
          bills: current.bills.map((item) => (item.ref === ref ? {
            ...item, cancelled: undefined,
            restored: [...(item.restored ?? []), { cancelledOn: cancelled.on, cancelReason: cancelled.reason, on: today, reason, amount: item.amount }],
          } : item)),
        }))
      },
      async correctBill(ref, fields, reason) {
        const bill = ledger.bills.find((item) => item.ref === ref)
        if (!bill || bill.cancelled) throw new Error(en.bill.alreadyCancelled)
        const existing = ledger.bills.find((item) => item.ref !== ref && item.company === bill.company && item.no === fields.no)
        if (existing) throw new Error(en.newBill.duplicate(fields.no, bill.company, existing.ref))
        const covered = bill.paid + bill.credited
        if (fields.amount < covered) throw new Error(en.correct.belowPaid(formatMoney(covered)))
        const before: BillFields = { no: bill.no, date: bill.date, amount: bill.amount, days: daysBetween(bill.due, bill.date) }
        setState((current) => ({
          ...current,
          bills: current.bills.map((item) => (item.ref === ref ? {
            ...item, no: fields.no, date: fields.date, due: addDays(fields.date, fields.days), amount: fields.amount,
            corrections: [...(item.corrections ?? []), { on: today, reason, before, after: fields }],
          } : item)),
        }))
      },
      async addCreditNote(billRef, amount, reason, date) {
        const bill = ledger.bills.find((item) => item.ref === billRef)
        if (!bill || bill.cancelled) throw new Error(en.bill.alreadyCancelled)
        if (amount > bill.balance) throw new Error(en.creditNote.tooMuch(formatMoney(bill.balance)))
        const id = 'CN-' + String(state.creditNotes.length + 1).padStart(6, '0')
        setState((current) => ({ ...current, creditNotes: [...current.creditNotes, { id, bill: billRef, amount, reason, date }] }))
        return id
      },
      async cancelCreditNote(id, reason) {
        const note = state.creditNotes.find((item) => item.id === id)
        if (!note || note.cancelled) throw new Error(en.creditNote.alreadyCancelled)
        setState((current) => ({ ...current, creditNotes: current.creditNotes.map((item) => (item.id === id ? { ...item, cancelled: { reason, on: today } } : item)) }))
      },
      companyAdmin: {
        async list() {
          return state.companies.map((company) => ({
            ...company,
            shops: state.customers.filter((customer) => customer.companies.includes(company.name)).length,
            openBills: ledger.bills.filter((bill) => bill.company === company.name && bill.status !== 'Cancelled' && bill.balance > 0).length,
          }))
        },
        async add(name, prefix) {
          const clean = name.trim()
          const code = prefix.trim().toUpperCase()
          if (!clean || !/^[A-Z]{2,4}$/.test(code)) throw new Error(en.settings.invalid)
          if (state.companies.some((company) => company.name.toLowerCase() === clean.toLowerCase())) throw new Error(en.settings.nameTaken(clean))
          if (state.companies.some((company) => company.prefix === code)) throw new Error(en.settings.prefixTaken(code))
          setState((current) => ({ ...current, companies: [...current.companies, { id: String(Date.now()), name: clean, prefix: code, active: true }] }))
        },
        async update(id, name, prefix) {
          const clean = name.trim()
          const code = prefix.trim().toUpperCase()
          if (!clean || !/^[A-Z]{2,4}$/.test(code)) throw new Error(en.settings.invalid)
          if (state.companies.some((company) => company.id !== id && company.name.toLowerCase() === clean.toLowerCase())) throw new Error(en.settings.nameTaken(clean))
          if (state.companies.some((company) => company.id !== id && company.prefix === code)) throw new Error(en.settings.prefixTaken(code))
          const old = state.companies.find((company) => company.id === id)?.name ?? ''
          const rename = (value: string) => (value === old ? clean : value)
          setState((current) => ({
            ...current,
            companies: current.companies.map((company) => (company.id === id ? { ...company, name: clean, prefix: code } : company)),
            customers: current.customers.map((customer) => ({ ...customer, companies: customer.companies.map(rename) })),
            bills: current.bills.map((bill) => ({ ...bill, company: rename(bill.company) })),
            payments: current.payments.map((payment) => ({ ...payment, company: rename(payment.company) })),
          }))
        },
        async reorder(ids) {
          setState((current) => ({ ...current, companies: ids.map((id) => current.companies.find((company) => company.id === id)!).filter(Boolean) }))
        },
        async setActive(id, active) {
          const company = state.companies.find((item) => item.id === id)
          const open = ledger.bills.filter((bill) => bill.company === company?.name && bill.status !== 'Cancelled' && bill.balance > 0).length
          if (!active && open) throw new Error(en.settings.hasOpenBills(open))
          setState((current) => ({ ...current, companies: current.companies.map((item) => (item.id === id ? { ...item, active } : item)) }))
        },
      },
      userAdmin: null,
      changePassword: null,
      bankAdmin: {
        async list() {
          return state.banks.map((bank) => ({ ...bank, cheques: state.payments.filter((payment) => payment.cheque?.bank === bank.name).length }))
            .sort((a, b) => a.name.localeCompare(b.name))
        },
        async add(name) {
          const clean = name.trim()
          if (!clean) throw new Error(en.banks.noName)
          if (state.banks.some((bank) => bank.name.toLowerCase() === clean.toLowerCase())) throw new Error(en.banks.nameTaken(clean))
          setState((current) => ({ ...current, banks: [...current.banks, { id: String(Date.now()), name: clean, active: true }] }))
        },
        async update(id, name) {
          const clean = name.trim()
          if (!clean) throw new Error(en.banks.noName)
          if (state.banks.some((bank) => bank.id !== id && bank.name.toLowerCase() === clean.toLowerCase())) throw new Error(en.banks.nameTaken(clean))
          const old = state.banks.find((bank) => bank.id === id)?.name
          setState((current) => ({
            ...current,
            banks: current.banks.map((bank) => (bank.id === id ? { ...bank, name: clean } : bank)),
            payments: current.payments.map((payment) => (payment.cheque && payment.cheque.bank === old ? { ...payment, cheque: { ...payment.cheque, bank: clean } } : payment)),
          }))
        },
        async setActive(id, active) {
          setState((current) => ({ ...current, banks: current.banks.map((bank) => (bank.id === id ? { ...bank, active } : bank)) }))
        },
      },
      async importOpening(_fileName, plan) {
        // The same steps as import_opening_balances, on the test-mode data.
        const key = (name: string, town: string) => name.trim().toLowerCase() + '|' + town.trim().toLowerCase()
        const customers = [...state.customers]
        const find = (name: string, town: string) => customers.find((customer) => key(customer.name, customer.town) === key(name, town))
        let shops = 0
        for (const row of plan.shops) {
          const known = find(row.name, row.town)
          if (known) {
            customers[customers.indexOf(known)] = { ...known, companies: [...new Set([...known.companies, ...row.companies])] }
            continue
          }
          customers.push({ id: 'C' + String(customers.length + 1).padStart(2, '0'), name: row.name.trim(), town: row.town.trim(), owner: row.owner, phone: row.phone,
            route: row.route, limit: row.limit, days: row.days, companies: row.companies })
          shops++
        }
        const bills = [...state.bills]
        const payments = [...state.payments]
        const left = new Map(ledger.bills.map((bill) => [bill.ref, bill.balance]))
        let opening = 0
        for (const row of plan.bills) {
          const shop = find(row.shop, row.town)!
          if (bills.some((bill) => bill.company === row.company && bill.no === row.no)) throw new Error(en.opening.billExists(row.no, row.company, ''))
          const ref = nextReference(bills)
          bills.push({ ref, no: row.no, company: row.company, customer: shop.id, date: row.date, due: addDays(row.date, row.days ?? shop.days), amount: row.amount })
          left.set(ref, row.amount - row.paid)
          if (row.paid) {
            opening++
            payments.push({ id: 'OB-' + String(opening + state.payments.filter((payment) => payment.opening).length).padStart(6, '0'), date: null, customer: shop.id,
              company: row.company, method: 'Cash', amount: row.paid, alloc: [{ bill: ref, amount: row.paid }], opening: true })
          }
        }
        let next = state.nextPayment
        for (const row of plan.cheques) {
          const shop = find(row.shop, row.town)!
          const targets = bills.filter((bill) => bill.customer === shop.id && bill.company === row.company && row.bills.includes(bill.no))
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ref < b.ref ? -1 : 1))
          let rest = row.amount
          const alloc = targets.flatMap((bill) => {
            const amount = Math.min(rest, left.get(bill.ref) ?? 0)
            if (amount <= 0) return []
            rest -= amount
            left.set(bill.ref, (left.get(bill.ref) ?? 0) - amount)
            return [{ bill: bill.ref, amount }]
          })
          payments.push({
            id: 'RC-' + String(next++).padStart(6, '0'), date: row.received ?? today, customer: shop.id, company: row.company, method: 'Cheque', amount: row.amount, alloc,
            cheque: { no: row.no, bank: row.bank, branch: row.branch || undefined, date: row.date, status: row.status === 'deposited' ? 'Deposited' : 'Received',
              ...(row.status === 'deposited' ? { deposited: row.deposited ?? today } : {}) },
          })
        }
        setState((current) => ({ ...current, customers, bills, payments, nextPayment: next }))
        return { shops, bills: plan.bills.length, payments: opening, cheques: plan.cheques.length }
      },
      reset() { setState(emptyState()) },
    }
  }, [state, today])
}

export { nextReference }
