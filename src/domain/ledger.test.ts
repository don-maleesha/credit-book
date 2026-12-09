import { describe, expect, it } from 'vitest'
import { demoAllocations, demoBills, demoDate } from '../store/demo'
import { sriLankaDate, summarize } from './ledger'

describe('Credit Book demo ledger', () => {
  it('totals open balances, overdue debt and uncleared cheque allocations', () => {
    expect(summarize(demoBills, demoAllocations, demoDate, '')).toMatchObject({
      outstanding: 2_780_000, overdue: 1_050_000, uncleared: 500_000,
    })
  })

  it('filters bills and balances to the selected company', () => {
    const result = summarize(demoBills, demoAllocations, demoDate, 'Wijaya Products')
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ balance: 700_000, status: 'Partly paid' })
  })

  it('reopens a bill after a cheque bounce and marks it overdue after the due date', () => {
    const dueToday = summarize(demoBills, demoAllocations, demoDate, 'Prima')
    expect(dueToday.rows[0]).toMatchObject({ balance: 680_000, status: 'Pending' })
    expect(summarize(demoBills, demoAllocations, '2026-11-29', 'Prima').overdue).toBe(680_000)
  })

  it('keeps a fully paid bill paid after its due date', () => {
    const result = summarize(demoBills, demoAllocations, demoDate, 'Samahan')
    expect(result.rows[0]).toMatchObject({ balance: 0, status: 'Paid' })
  })

  it('uses the Sri Lankan business date at midnight', () => {
    expect(sriLankaDate(new Date('2026-11-27T18:29:59Z'))).toBe('2026-11-27')
    expect(sriLankaDate(new Date('2026-11-27T18:30:00Z'))).toBe(demoDate)
  })
})
