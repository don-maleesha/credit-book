import { useEffect, useState } from 'react'
import { NavLink } from 'react-router'
import { useToast } from '../components/Toast'
import { reportRows } from '../domain/queries'
import { formatDate } from '../domain/format'
import { downloadWorkbook, type Cell } from '../domain/sheet'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'

const t = en.reports

/** The report pages, as tabs under the one Reports menu item (keeps the menu at 5 or 6 items, UX-1). */
export const reportPaths = ['/ageing', '/collections', '/bank-run']

export function ReportTabs() {
  const tabs: [string, string][] = [['/ageing', t.tabs.ageing], ['/collections', t.tabs.collections], ['/bank-run', t.tabs.bankRun]]
  return <nav className="chips report-tabs no-print" aria-label={t.label}>
    {tabs.map(([to, label]) => <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'chip on' : 'chip')}>{label}</NavLink>)}
  </nav>
}

/**
 * Print, which also saves as PDF from the browser's print dialog (FR-40, FR-41); and Excel when given
 * rows. Both cover the whole report, not just the page on screen: rows may first ask the database
 * for every row, and onPrint does the same before printing.
 */
export function ReportActions({ sheet, onPrint }: { sheet?: { file: string; name: string; rows: () => Cell[][] | Promise<Cell[][]> }; onPrint?: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function excel() {
    if (!sheet) return
    setBusy(true)
    try {
      downloadWorkbook(sheet.file, sheet.name, await sheet.rows())
    } catch {
      toast(en.app.queryFailed)
    } finally {
      setBusy(false)
    }
  }
  return <span className="btn-row no-print">
    {sheet && <button type="button" className="btn" disabled={busy} onClick={excel}>{t.excel}</button>}
    <button type="button" className="btn" onClick={onPrint ?? (() => window.print())}>{t.print}</button>
  </span>
}

/**
 * Printing a report that comes a page at a time: start() asks for every row (the screen still shows
 * only the page in view, the rest hidden until printed), and usePrintWhen prints once they are in.
 */
export function usePrintAll() {
  const [printing, setPrinting] = useState(false)
  return { printing, start: () => setPrinting(true), done: () => setPrinting(false) }
}

export function usePrintWhen(print: ReturnType<typeof usePrintAll>, ready: boolean) {
  const { printing, done } = print
  useEffect(() => {
    if (!printing || !ready) return
    window.print()
    done()
    // done only sets state, so a new one on each render changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printing, ready])
}

/** The page query, or every row while printing. */
export const pageOrAll = (printing: boolean, offset: number, limit: number) => (printing ? { offset: 0, limit: reportRows } : { offset, limit })

/** When every row is in the table (all), those off the page in view stay hidden on screen until printed. */
export const rowOnPage = (all: boolean, offset: number, limit: number) => (index: number, other?: string) =>
  [other, !all || (index >= offset && index < offset + limit) ? '' : 'off-page'].filter(Boolean).join(' ') || undefined

/** A line shown only on paper: which company and when it was printed. */
export function PrintNote() {
  const store = useStore()
  const { company } = useCompany()
  return <p className="print-only print-note">{t.printed(formatDate(store.today), company)}</p>
}
