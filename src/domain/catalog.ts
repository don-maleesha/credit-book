import type { Bill } from './ledger'

export type Supplier = { id: number; name: string }

export type CustomerInput = {
  shop: string
  town: string
  ownerName: string
  phone: string
  route: string
  creditLimit: number
  creditPeriod: number
  companyIds: number[]
}
/** FR-32: a reminder only. An empty companyIds list means all of the shop's companies. */
export type Blacklist = { reason: string; on: string; companyIds: number[] }
export type Customer = CustomerInput & { id: number; blacklist?: Blacklist | null }
/** banks and chequeNumberLength arrive with migration 202612090001, nextBillReference with 202612110001. */
export type Catalog = { companies: Supplier[]; customers: Customer[]; isOwner: boolean; userName?: string; banks?: Supplier[]; chequeNumberLength?: number; nextBillReference?: string }

export type BillInput = {
  customerId: number
  companyId: number
  billNo: string
  billDate: string
  amount: number
  creditPeriod: number
}

export function dueDate(billDate: string, creditPeriod: number) {
  const date = new Date(billDate + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + creditPeriod)
  return date.toISOString().slice(0, 10)
}

export function creditWarnings(rows: (Bill & { balance: number; status: string })[], customer: Customer, amount: number) {
  const bills = rows.filter((row) => row.customerId === customer.id)
  const current = bills.reduce((total, bill) => total + bill.balance, 0)
  const projected = current + amount
  const used = customer.creditLimit > 0 ? projected * 100 / customer.creditLimit : null
  return {
    current, projected, used,
    warning: used === null ? null : used > 100 ? 'Over credit limit' : used >= 80 ? 'Near credit limit' : null,
    overdue: bills.some((bill) => bill.status === 'Overdue'),
  }
}
