import { useState, useSyncExternalStore } from 'react'

// How many rows each list shows at a time: one choice for every list, kept in this browser.
export const pageSizes = [10, 25, 50, 100] as const
export const defaultPageSize = 10
const storageKey = 'credit-book.page-size'

const listeners = new Set<() => void>()

function read(): number {
  try {
    const saved = Number(localStorage.getItem(storageKey))
    return (pageSizes as readonly number[]).includes(saved) ? saved : defaultPageSize
  } catch {
    return defaultPageSize
  }
}
let current = typeof localStorage === 'undefined' ? defaultPageSize : read()

export function setPageSize(size: number) {
  if (!(pageSizes as readonly number[]).includes(size) || size === current) return
  current = size
  try { localStorage.setItem(storageKey, String(size)) } catch { /* private mode: kept until reload */ }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Exported for the tests; screens use usePageSize. */
export const currentPageSize = () => current
export { subscribe as subscribePageSize }

/** The rows per page chosen in any list's pager. */
export function usePageSize() {
  return useSyncExternalStore(subscribe, () => current, () => defaultPageSize)
}

/**
 * Which page of a list is on screen. The page goes back to the first when the list changes
 * (reset: anything that changes what is listed, such as the filters) or the page size changes.
 */
export function usePage(reset: string) {
  const limit = usePageSize()
  const signature = reset + '|' + limit
  const [page, setPage] = useState({ signature, offset: 0 })
  const offset = page.signature === signature ? page.offset : 0
  return { offset, limit, setOffset: (next: number) => setPage({ signature, offset: next }) }
}
