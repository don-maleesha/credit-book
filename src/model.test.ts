import { describe, expect, it } from 'vitest'
import { demoCustomers, demoLedger, demoToday } from './demoData'
import { ageBuckets, allocate, chequeWarnings, compute, normalizeChequeNumber, sumBalance } from './model'

const customers = demoCustomers()
const { bills, payments } = demoLedger(customers)
const ledger = compute(customers, bills, payments, demoToday)

describe('demo data is the prototype sample data', () => {
  it('has the prototype totals (docs/credit-book-prototype.html)', () => {
    const open = ledger.bills.filter((bill) => bill.balance > 0)
    expect(ledger.bills).toHaveLength(64)
    expect(sumBalance(open)).toBe(1_196_010_00)
    expect(sumBalance(open.filter((bill) => bill.status === 'Overdue'))).toBe(397_180_00)
    expect(ageBuckets(ledger.bills)).toEqual([798_830_00, 206_030_00, 147_160_00, 43_990_00, 0])
    expect(ledger.payments.filter((payment) => payment.cheque?.status === 'Bounced')).toHaveLength(2)
  })

  it('gives every bill a system reference and keeps the printed number (FR-11, FR-12)', () => {
    expect(ledger.bills[0]).toMatchObject({ ref: 'BL-000001', no: 'SM-6705' })
  })
})

describe('payments and cheques', () => {
  it('applies a payment to the ticked bills, oldest first (UX-6)', () => {
    const open = ledger.bills.filter((bill) => bill.balance > 0).slice(0, 2)
    const ticked = new Set(open.map((bill) => bill.ref))
    const result = allocate(open, ticked, open[0].balance + 100)
    expect(result.plan).toEqual([{ bill: open[0].ref, amount: open[0].balance }, { bill: open[1].ref, amount: 100 }])
    expect(allocate(open, new Set([open[1].ref]), open[1].balance + 500).left).toBe(500)
  })

  it('accepts only 6-digit cheque numbers, keeping leading zeros (BR-7)', () => {
    expect(normalizeChequeNumber(' 004 123 ')).toBe('004123')
    expect(normalizeChequeNumber('12345')).toBeNull()
    expect(normalizeChequeNumber('1234567')).toBeNull()
    expect(normalizeChequeNumber('12a456')).toBeNull()
  })

  it('warns about duplicate, stale and far post-dated cheques (BR-7)', () => {
    const existing = ledger.payments.find((payment) => payment.cheque)!.cheque!
    expect(chequeWarnings(ledger.payments, existing.no, existing.bank, demoToday, demoToday)).toEqual(['duplicate'])
    expect(chequeWarnings([], '123456', 'HNB', '2026-05-27', demoToday)).toEqual(['stale'])
    expect(chequeWarnings([], '123456', 'HNB', '2027-02-27', demoToday)).toEqual(['farFuture'])
    expect(chequeWarnings([], '123456', 'HNB', '2026-12-28', demoToday)).toEqual([])
  })

  it('reopens a bill when its cheque bounces and strikes a cancelled bill to zero', () => {
    const bounced = ledger.payments.find((payment) => payment.cheque?.status === 'Bounced')!
    const bill = ledger.bills.find((item) => item.ref === bounced.alloc[0].bill)!
    expect(bill.bounced).toBe(true)
    expect(bill.balance).toBeGreaterThan(0)
    const cancelled = compute(customers, bills.map((item) => (item.ref === bill.ref ? { ...item, cancelled: { reason: 'Wrong shop', on: demoToday } } : item)), payments, demoToday)
    expect(cancelled.bills.find((item) => item.ref === bill.ref)).toMatchObject({ status: 'Cancelled', balance: 0 })
  })
})
