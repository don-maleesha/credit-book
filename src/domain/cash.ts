import type { Bill, Company } from './ledger'

export type CashPayment = {
  requestKey: string
  shop: string
  company: Company
  billReferences: string[]
  amount: number
  receivedOn: string
}

export function parseAmount(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return amount > 0 && amount <= 2_147_483_647 ? amount : null
}

export function compareBills(first: Bill, second: Bill) {
  if (first.billDate !== second.billDate) return first.billDate < second.billDate ? -1 : 1
  if (first.reference === second.reference) return 0
  return first.reference < second.reference ? -1 : 1
}

export function previewCashPayment(
  bills: (Bill & { balance: number })[],
  selected: string[],
  amount: number,
) {
  let remaining = amount
  const chosen = new Set(selected)
  const allocations = [...bills].sort(compareBills).flatMap((bill) => {
    if (!chosen.has(bill.reference) || bill.balance <= 0 || remaining <= 0) return []
    const applied = Math.min(bill.balance, remaining)
    remaining -= applied
    return [{ billReference: bill.reference, amount: applied }]
  })
  return { allocations, remaining }
}
