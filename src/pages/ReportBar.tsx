import { NavLink } from 'react-router'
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

/** Print, which also saves as PDF from the browser's print dialog (FR-40, FR-41); and Excel when given rows. */
export function ReportActions({ sheet }: { sheet?: { file: string; name: string; rows: () => Cell[][] } }) {
  return <span className="btn-row no-print">
    {sheet && <button type="button" className="btn" onClick={() => downloadWorkbook(sheet.file, sheet.name, sheet.rows())}>{t.excel}</button>}
    <button type="button" className="btn" onClick={() => window.print()}>{t.print}</button>
  </span>
}

/** A line shown only on paper: which company and when it was printed. */
export function PrintNote() {
  const store = useStore()
  const { company } = useCompany()
  return <p className="print-only print-note">{t.printed(formatDate(store.today), company)}</p>
}
