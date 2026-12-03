import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

// FR-1 / FR-2: one company selection shared by every page, kept for the browser session.
// '' means "All companies".

export const companyStorageKey = 'credit-book.company'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function sessionStore(): StorageLike | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Returns the saved company if it is still one of the active companies, otherwise ''. */
export function readStoredCompany(storage: StorageLike | null, companies: readonly string[]) {
  try {
    const saved = storage?.getItem(companyStorageKey) ?? ''
    return companies.includes(saved) ? saved : ''
  } catch {
    return ''
  }
}

export function writeStoredCompany(storage: StorageLike | null, company: string) {
  try {
    if (company) storage?.setItem(companyStorageKey, company)
    else storage?.removeItem(companyStorageKey)
  } catch {
    // Storage can be blocked (private mode). The selection still works for this page view.
  }
}

type CompanyState = {
  companies: readonly string[]
  company: string
  setCompany: (company: string) => void
  /** True while a form that depends on the current company is open. */
  locked: boolean
  setLocked: (locked: boolean) => void
}

const CompanyContext = createContext<CompanyState | null>(null)

export function CompanyProvider({ companies, children }: { companies: readonly string[]; children: ReactNode }) {
  const [selected, setSelected] = useState(() => readStoredCompany(sessionStore(), companies))
  const [locked, setLocked] = useState(false)
  const company = companies.includes(selected) ? selected : ''

  const setCompany = useCallback((next: string) => {
    const value = companies.includes(next) ? next : ''
    setSelected(value)
    writeStoredCompany(sessionStore(), value)
  }, [companies])

  const value = useMemo(() => ({ companies, company, setCompany, locked, setLocked }), [companies, company, setCompany, locked])
  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>
}

export function useCompany() {
  const state = useContext(CompanyContext)
  if (!state) throw new Error('useCompany must be used inside CompanyProvider')
  return state
}
