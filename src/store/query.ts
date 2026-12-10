import { useEffect, useState } from 'react'
import type { Queries } from '../domain/queries'
import { en } from '../i18n/en'
import { useStore, type Store } from '.'
import { usePulse } from './pulse'

export type QueryResult<T> = {
  data: T | undefined
  /** Waiting for the first answer, or for a fresh one after a change. */
  loading: boolean
  error: string
  retry(): void
}

/**
 * Asks the store one question (NFR-1) and answers again after every save, since each save gives a
 * new store. While a fresh answer is on its way the last one stays on screen. key names the
 * question; null asks nothing. keep also shows the last answer while a different question
 * (another page, another search) is on its way.
 */
export function useQuery<T>(key: string | null, ask: (queries: Queries) => Promise<T>, keep = false): QueryResult<T> {
  const store = useStore()
  const [result, setResult] = useState<{ key: string; store: Store; data?: T; error?: string }>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (key === null) return
    let live = true
    let answer = store.cache.get(key) as Promise<T> | undefined
    if (!answer) {
      answer = ask(store.queries)
      store.cache.set(key, answer)
      answer.catch(() => store.cache.delete(key))
    }
    answer.then(
      (data) => { if (live) setResult({ key, store, data }) },
      (error: { code?: string }) => {
        if (live) setResult((last) => ({ key, store, data: last?.key === key ? last.data : undefined, error: error?.code === '42501' ? en.app.noAccess : en.app.queryFailed }))
      },
    )
    return () => { live = false }
    // ask is a new function on every render; key says what it asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key, attempt])

  const same = key !== null && result?.key === key
  return {
    data: same || keep ? result?.data : undefined,
    loading: key !== null && !(same && result?.store === store),
    error: same ? result?.error ?? '' : '',
    retry: () => setAttempt((count) => count + 1),
  }
}

/**
 * Dashboard and menu badges (FR-38, FR-39). Asked again after every save and on every pulse beat,
 * keeping the last figures on screen meanwhile. Earlier beats' answers are dropped from the cache.
 */
export function useSummary() {
  const store = useStore()
  const key = 'summary:' + usePulse()
  for (const old of store.cache.keys()) if (old.startsWith('summary:') && old !== key) store.cache.delete(old)
  return useQuery(key, (queries) => queries.summary(), true)
}

/** The value once it has stopped changing for a moment, so a search asks once per pause in typing. */
export function useSettled<T>(value: T, delay = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
