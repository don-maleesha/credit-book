export const companies = ['Raigam', 'Wijaya Products', 'Prima', 'Samahan'] as const
export type Company = string

export type Bill = {
  reference: string
  billNo?: string | null
  customerId?: number | null
  shop: string
  company: Company
  billDate: string
  dueDate: string
  amount: number
}

export type Allocation = {
  billReference: string
  amount: number
  state: 'cash' | 'in_hand' | 'deposited' | 'cleared' | 'bounced'
  /** Sent by the dashboard from migration 202612080001; one payment can cover several bills. */
  paymentReference?: string
  /** The date the payment was received; null for payments recorded without one. */
  receivedOn?: string | null
}

export function sriLankaDate(now: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((item) => item.type === type)?.value
  return [part('year'), part('month'), part('day')].join('-')
}

export function summarize(bills: Bill[], allocations: Allocation[], today: string, company: Company | '') {
  const payments = new Map<string, { paid: number; uncleared: number }>()

  for (const allocation of allocations) {
    if (allocation.state === 'bounced') continue
    const payment = payments.get(allocation.billReference) ?? { paid: 0, uncleared: 0 }
    payment.paid += allocation.amount
    if (allocation.state === 'in_hand' || allocation.state === 'deposited') {
      payment.uncleared += allocation.amount
    }
    payments.set(allocation.billReference, payment)
  }

  const rows = bills.filter((bill) => !company || bill.company === company).map((bill) => {
    const payment = payments.get(bill.reference)
    const paid = payment?.paid ?? 0
    const balance = bill.amount - paid
    const status = balance === 0 ? 'Paid'
      : bill.dueDate < today ? 'Overdue'
      : paid > 0 ? 'Partly paid' : 'Pending'
    return { ...bill, balance, status, uncleared: payment?.uncleared ?? 0 }
  })

  const totals = { outstanding: 0, overdue: 0, uncleared: 0 }
  for (const row of rows) {
    totals.outstanding += row.balance
    if (row.status === 'Overdue') totals.overdue += row.balance
    totals.uncleared += row.uncleared
  }
  return { rows, ...totals }
}
