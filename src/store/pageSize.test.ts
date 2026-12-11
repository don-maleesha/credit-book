import { afterEach, describe, expect, it, vi } from 'vitest'

// Lists show 10 rows by default; the choice of 10, 25, 50 or 100 is shared and kept in the browser.
function storage(saved: Record<string, string> = {}) {
  return { getItem: (key: string) => saved[key] ?? null, setItem: (key: string, value: string) => { saved[key] = value }, saved }
}
async function load(saved?: Record<string, string>) {
  vi.resetModules()
  const store = storage(saved)
  vi.stubGlobal('localStorage', store)
  return { ...(await import('./pageSize')), store }
}

describe('rows per page', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('starts at 10 rows', async () => {
    const { currentPageSize } = await load()
    expect(currentPageSize()).toBe(10)
  })

  it('keeps the chosen size, tells every list, and ignores sizes it does not offer', async () => {
    const { currentPageSize, setPageSize, subscribePageSize, store } = await load()
    let told = 0
    const stop = subscribePageSize(() => { told += 1 })
    setPageSize(25)
    expect([currentPageSize(), told, store.saved['credit-book.page-size']]).toEqual([25, 1, '25'])
    setPageSize(7)
    setPageSize(25)
    expect([currentPageSize(), told]).toEqual([25, 1])
    stop()
  })

  it('remembers the size from the last visit, unless it is not one it offers', async () => {
    expect((await load({ 'credit-book.page-size': '50' })).currentPageSize()).toBe(50)
    expect((await load({ 'credit-book.page-size': '7' })).currentPageSize()).toBe(10)
  })
})
