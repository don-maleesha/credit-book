import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { BlacklistForm } from '../forms/BlacklistForm'
import { NewBillForm } from '../forms/NewBillForm'
import { NewCustomerForm } from '../forms/NewCustomerForm'
import { PaymentForm } from '../forms/PaymentForm'
import { useStore } from '../store'

// Screen state the prototype keeps in S (bill filter and search, cheque tab) and the open form.
export type BillFilter = 'All' | 'Pending' | 'Partly paid' | 'Overdue' | 'Paid' | 'Cancelled'
export type ChequeTab = 'Received' | 'Deposited' | 'Cleared' | 'Bounced' | 'All'
type OpenForm =
  | { kind: 'bill'; customer?: string }
  | { kind: 'payment'; bill?: string; customer?: string }
  | { kind: 'customer'; edit?: string }
  | { kind: 'blacklist'; customer: string }
  | null

type Workspace = {
  billFilter: BillFilter
  setBillFilter: (filter: BillFilter) => void
  billSearch: string
  setBillSearch: (search: string) => void
  chequeTab: ChequeTab
  setChequeTab: (tab: ChequeTab) => void
  openNewBill: (customer?: string) => void
  openPayment: (options?: { bill?: string; customer?: string }) => void
  openNewCustomer: () => void
  openEditCustomer: (id: string) => void
  openBlacklist: (id: string) => void
}

const WorkspaceContext = createContext<Workspace | null>(null)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [billFilter, setBillFilter] = useState<BillFilter>('All')
  const [billSearch, setBillSearch] = useState('')
  const [chequeTab, setChequeTab] = useState<ChequeTab>('Received')
  const [form, setForm] = useState<OpenForm>(null)
  const store = useStore()
  const find = (id?: string) => store.ledger.customers.find((customer) => customer.id === id)

  const value = useMemo<Workspace>(() => ({
    billFilter, setBillFilter, billSearch, setBillSearch, chequeTab, setChequeTab,
    openNewBill: (customer) => setForm({ kind: 'bill', customer }),
    openPayment: (options) => setForm({ kind: 'payment', ...options }),
    openNewCustomer: () => setForm({ kind: 'customer' }),
    openEditCustomer: (id) => setForm({ kind: 'customer', edit: id }),
    openBlacklist: (id) => setForm({ kind: 'blacklist', customer: id }),
  }), [billFilter, billSearch, chequeTab])

  const close = () => setForm(null)
  return <WorkspaceContext.Provider value={value}>
    {children}
    {form?.kind === 'bill' && <NewBillForm customer={form.customer} onClose={close} />}
    {form?.kind === 'payment' && <PaymentForm bill={form.bill} customer={form.customer} onClose={close} />}
    {form?.kind === 'customer' && <NewCustomerForm customer={find(form.edit)} onClose={close} />}
    {form?.kind === 'blacklist' && find(form.customer) && <BlacklistForm customer={find(form.customer)!} onClose={close} />}
  </WorkspaceContext.Provider>
}

export function useWorkspace() {
  const state = useContext(WorkspaceContext)
  if (!state) throw new Error('useWorkspace must be used inside WorkspaceProvider')
  return state
}
