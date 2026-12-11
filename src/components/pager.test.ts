import { describe, expect, it } from 'vitest'
import { pageNumbers } from './ui'

// Numbered pages with "…" for long runs: first, last and the pages around the current one.
describe('page numbers', () => {
  it('shows every page when there are few', () => {
    expect(pageNumbers(1, 1)).toEqual([1])
    expect(pageNumbers(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('keeps the first and last pages and the current one with its neighbours', () => {
    expect(pageNumbers(1, 12)).toEqual([1, 2, 3, 4, 5, null, 12])
    expect(pageNumbers(4, 12)).toEqual([1, 2, 3, 4, 5, null, 12])
    expect(pageNumbers(5, 12)).toEqual([1, null, 4, 5, 6, null, 12])
    expect(pageNumbers(9, 12)).toEqual([1, null, 8, 9, 10, 11, 12])
    expect(pageNumbers(12, 12)).toEqual([1, null, 8, 9, 10, 11, 12])
  })

  it('shows fewer numbers on phones', () => {
    expect(pageNumbers(1, 12, 0)).toEqual([1, 2, 3, null, 12])
    expect(pageNumbers(6, 12, 0)).toEqual([1, null, 6, null, 12])
    expect(pageNumbers(12, 12, 0)).toEqual([1, null, 10, 11, 12])
    expect(pageNumbers(2, 5, 0)).toEqual([1, 2, 3, 4, 5])
  })
})
