import { useRef, type KeyboardEvent } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { Icon, type IconName } from '../components/Icon'
import { useToast } from '../components/Toast'
import { formatDate } from '../domain/format'
import { en } from '../i18n/en'
import { scopeSummary } from '../domain/queries'
import { useStore } from '../store'
import { useSummary } from '../store/query'
import { useCompany } from './company'
import { reportPaths } from '../pages/ReportBar'

type MenuItem = { to: string; label: string; short?: string; icon: IconName }

// Prototype NAV: five items, plus Settings for the owner (UX-1 allows 5 to 6).
const menu: MenuItem[] = [
  { to: '/', label: en.nav.dashboard, icon: 'dashboard' },
  { to: '/bills', label: en.nav.bills, icon: 'bills' },
  { to: '/cheques', label: en.nav.cheques, icon: 'cheques' },
  { to: '/customers', label: en.nav.customers, icon: 'customers' },
  { to: '/ageing', label: en.nav.ageing, short: en.nav.ageingShort, icon: 'ageing' },
]

/** Prototype shell: left rail and sticky top bar on desktop, bottom tab bar on phones. */
export function AppShell({ onSignOut }: { onSignOut?: () => void }) {
  const store = useStore()
  const { company } = useCompany()
  const toast = useToast()
  const { pathname } = useLocation()
  // Reports is one menu item over several pages.
  const onReports = reportPaths.some((path) => pathname.startsWith(path))
  const summary = useSummary().data
  const scoped = summary && scopeSummary(summary, company)
  const items = store.user.isOwner ? [...menu, { to: '/settings', label: en.nav.settings, icon: 'settings' as const }] : menu
  const counts: Record<string, number> = {
    '/bills': scoped?.overdueBills ?? 0,
    '/cheques': scoped?.ready ?? 0,
  }

  const link = (item: MenuItem, tab: boolean) =>
    <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive || (item.to === '/ageing' && onReports) ? 'on' : undefined)}>
      <Icon name={item.icon} />{tab && item.short ? item.short : item.label}
      {/* FR-39: on phones the tab bar is the menu, so it shows the counts too, on the icon. */}
      {counts[item.to] ? <span className="count" aria-label={en.nav.needAttention(counts[item.to])}>{tab && counts[item.to] > 99 ? '99+' : counts[item.to]}</span> : null}
    </NavLink>

  return <>
    <div className="app">
      <aside className="rail">
        <div className="brand"><div className="brand-mark" aria-hidden="true">{en.app.mark}</div><div><b>{en.app.name}</b><small>{store.distributor}</small></div></div>
        <nav className="nav" aria-label={en.nav.menu}>{items.map((item) => link(item, false))}</nav>
        {store.demo
          ? <div className="proto">{en.app.demoNote}<br /><button type="button" onClick={() => { store.reset?.(); toast(en.app.demoResetDone) }}>{en.app.demoReset}</button></div>
          : <div className="rail-user"><span><b>{store.user.name}</b><br />{store.user.isOwner ? en.roles.owner : en.roles.clerk}</span>
            {onSignOut && <button type="button" className="btn" onClick={onSignOut}>{en.topbar.signOut}</button>}</div>}
      </aside>
      <main style={{ minWidth: 0 }}>
        <div className="topbar">
          <div className="mobile-brand"><div className="brand-mark" aria-hidden="true">{en.app.mark}</div><b>{en.app.name}</b>
            {(onSignOut || store.user.isOwner) && <span className="mobile-links">
              {store.user.isOwner && <NavLink to="/settings" className="btn sm">{en.nav.settings}</NavLink>}
              {onSignOut && <button type="button" className="btn sm" onClick={onSignOut}>{en.topbar.signOut}</button>}</span>}</div>
          <span className="lbl" id="coLabel">{en.topbar.company}</span>
          <CompanySwitcher />
          <span className="today">{en.topbar.today(formatDate(store.today))}</span>
        </div>
        <Outlet />
      </main>
    </div>
    {/* Phones keep five tabs (six do not fit at 13px); the owner reaches Settings from the top bar. */}
    <nav className="tabbar" aria-label={en.nav.menu}>{menu.map((item) => link(item, true))}</nav>
  </>
}

/** Segmented radio group: arrow keys move the selection (design spec section 8). */
function CompanySwitcher() {
  const { companies, company, setCompany } = useCompany()
  const options = ['', ...companies]
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (options.indexOf(company) + step + options.length) % options.length
    setCompany(options[next])
    buttons.current[next]?.focus()
  }

  return <div className="seg-wrap"><div className="seg" role="radiogroup" aria-labelledby="coLabel" onKeyDown={onKeyDown}>
    {options.map((value, index) => <button key={value || 'all'} ref={(element) => { buttons.current[index] = element }}
      type="button" role="radio" aria-checked={company === value} tabIndex={company === value ? 0 : -1}
      className={company === value ? 'on' : undefined} onClick={() => setCompany(value)}>
      {value || en.topbar.allCompanies}
    </button>)}
  </div></div>
}
