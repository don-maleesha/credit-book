import { describe, expect, it } from 'vitest'
import { demoCustomers, demoLedger, demoToday } from '../store/demoData'
import { ageBuckets, allocate, chequeWarnings, compute, earlierCheque, normalizeChequeNumber, shopCredit, sumBalance, type Payment } from './model'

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
    // The length is a setting (BR-7).
    expect(normalizeChequeNumber('1234567', 7)).toBe('1234567')
    expect(normalizeChequeNumber('123456', 7)).toBeNull()
  })

  it('keeps what a payment does not apply as shop credit, and a reversed payment stops counting (FR-34, FR-35)', () => {
    const bill = ledger.bills.find((item) => item.balance > 0 && !item.pays.length)!
    const paid: Payment = { id: 'RC-000900', date: demoToday, customer: bill.customer, company: bill.company, method: 'Cash', amount: bill.balance + 5_000, alloc: [{ bill: bill.ref, amount: bill.balance }] }
    const after = compute(customers, bills, [...payments, paid], demoToday)
    expect(after.bills.find((item) => item.ref === bill.ref)).toMatchObject({ balance: 0, status: 'Paid' })
    expect(shopCredit(after.payments, bill.customer, bill.company)).toBe(5_000)

    const reversed = compute(customers, bills, [...payments, { ...paid, reversed: { reason: 'Wrong shop', on: demoToday } }], demoToday)
    expect(reversed.bills.find((item) => item.ref === bill.ref)?.balance).toBe(bill.balance)
    expect(shopCredit(reversed.payments, bill.customer, bill.company)).toBe(0)
  })

  it('takes active credit notes off the balance; a cancelled one stops counting (FR-33, BR-1)', () => {
    const bill = ledger.bills.find((item) => item.balance > 0 && !item.pays.length)!
    const notes = [
      { id: 'CN-000001', bill: bill.ref, amount: 1_000, reason: 'Returned stock', date: demoToday },
      { id: 'CN-000002', bill: bill.ref, amount: 500, reason: 'Discount', date: demoToday, cancelled: { reason: 'Entered twice', on: demoToday } },
    ]
    const after = compute(customers, bills, payments, demoToday, notes).bills.find((item) => item.ref === bill.ref)!
    expect(after).toMatchObject({ credited: 1_000, balance: bill.balance - 1_000, status: bill.status === 'Overdue' ? 'Overdue' : 'Partly paid' })
    expect(after.notes).toHaveLength(2)
  })

  it('finds the earlier payment with the same cheque, ignoring reversed ones (BR-7)', () => {
    const bounced = ledger.payments.find((payment) => payment.cheque?.status === 'Bounced')!
    expect(earlierCheque(ledger.payments, bounced.cheque!.no, bounced.cheque!.bank)?.id).toBe(bounced.id)
    const reversed = ledger.payments.map((payment) => (payment.id === bounced.id ? { ...payment, reversed: { reason: 'Error', on: demoToday } } : payment))
    expect(earlierCheque(reversed, bounced.cheque!.no, bounced.cheque!.bank)).toBeUndefined()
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
