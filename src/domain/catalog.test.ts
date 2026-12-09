import { describe, expect, it } from 'vitest'
import { creditWarnings, dueDate, type Customer } from './catalog'
import { demoAllocations, demoBills, demoDate } from '../store/demo'
import { summarize } from './ledger'

const shop: Customer = {
  id: 1, shop: 'Lake Road Stores', town: 'Kandy', companyIds: [1, 2], ownerName: '',
  phone: '', route: 'Town', creditLimit: 3_000_000, creditPeriod: 30,
}
const bills = demoBills.map((bill) => ({ ...bill, customerId: bill.shop === shop.shop ? 1 : 2 }))
const { rows } = summarize(bills, demoAllocations, demoDate, '')

describe('bill entry', () => {
  it('adds calendar days across months and years', () => {
    expect(dueDate('2026-12-15', shop.creditPeriod)).toBe('2027-01-14')
  })

  it('uses balances across companies, warns at 80%, and flags values over 100%', () => {
    expect(creditWarnings(rows, shop, 300_000)).toEqual({
      current: 2_100_000, projected: 2_400_000, used: 80, warning: 'Near credit limit', overdue: true,
    })
    expect(creditWarnings(rows, shop, 900_001).warning).toBe('Over credit limit')
    expect(creditWarnings(rows, { ...shop, creditLimit: 0 }, 300_000).used).toBeNull()
  })
})
