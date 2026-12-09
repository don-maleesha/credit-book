import { describe, expect, it } from 'vitest'
import { parseAmount, previewCashPayment } from './cash'
import { demoAllocations, demoBills, demoDate } from '../store/demo'
import { summarize } from './ledger'

const { rows } = summarize(demoBills, demoAllocations, demoDate, 'Raigam')

describe('cash payment preview', () => {
  it('parses rupees without rounding cents', () => {
    expect(parseAmount('10500.01')).toBe(1_050_001)
    for (const invalid of ['0', '1.001', '-4', '1e3', '21474836.48']) {
      expect(parseAmount(invalid)).toBeNull()
    }
  })

  it('clears the oldest bill before allocating the remainder to the next bill', () => {
    expect(previewCashPayment([...rows].reverse(), ['RG-1048', 'RG-1043'], 1_100_000)).toEqual({
      allocations: [
        { billReference: 'RG-1043', amount: 1_050_000 },
        { billReference: 'RG-1048', amount: 50_000 },
      ],
      remaining: 0,
    })
  })

  it('excludes unticked bills and reports the unapplied remainder', () => {
    expect(previewCashPayment(rows, ['RG-1048'], 400_000)).toEqual({
      allocations: [{ billReference: 'RG-1048', amount: 350_000 }], remaining: 50_000,
    })
  })
})
