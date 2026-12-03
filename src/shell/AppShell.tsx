import { useRef, type KeyboardEvent } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { Icon, type IconName } from '../components/Icon'
import { Button } from '../components/ui'
import { formatDate } from '../format'
import { en } from '../i18n/en'
import { useCompany } from './company'

export type MenuBadges = Partial<Record<'bills' | 'cheques', number>>
export type ShellUser = { name: string; isOwner: boolean }

type MenuItem = { to: string; label: string; short?: string; icon: IconName; badge?: keyof MenuBadges }

// Design spec section 6.1: five items (UX-1 allows 5 to 6).
const menu: MenuItem[] = [
  { to: '/', label: en.nav.dashboard, icon: 'dashboard' },
  { to: '/bills', label: en.nav.bills, icon: 'bills', badge: 'bills' },
  { to: '/cheques', label: en.nav.cheques, icon: 'cheques', badge: 'cheques' },
  { to: '/customers', label: en.nav.customers, icon: 'customers' },
  { to: '/ageing', label: en.nav.ageing, short: en.nav.ageingShort, icon: 'ageing' },
]
// Owner-only sixth item. On phones it moves to the top bar so the tab bar keeps five tabs.
const settingsItem: MenuItem = { to: '/settings', label: en.nav.settings, icon: 'settings' }

export function AppShell({ today, user, distributor, demo, badges = {}, onSignOut }: {
  today: string
  user: ShellUser
  distributor?: string
  demo?: boolean
  badges?: MenuBadges
  onSignOut?: () => void
}) {
  const railItems = user.isOwner ? [...menu, settingsItem] : menu
  const link = (item: MenuItem, short: boolean) => {
    const count = item.badge ? badges[item.badge] : undefined
    return <NavLink key={item.to} to={item.to} end={item.to === '/'}
      className={({ isActive }) => (isActive ? 'active' : undefined)}>
      <Icon name={item.icon} />
      <span>{short && item.short ? item.short : item.label}</span>
      {count ? <span className="badge" aria-label={en.nav.needAttention(count)}>{count}</span> : null}
    </NavLink>
  }

  return <>
    <div className="app">
      <aside className="rail">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">{en.app.mark}</span>
          <span className="brand-text"><b>{en.app.name}</b>{distributor && <small>{distributor}</small>}</span>
        </Link>
        <nav className="nav" aria-label={en.nav.menu}>{railItems.map((item) => link(item, false))}</nav>
        <div className="rail-foot">
          {demo && <p className="rail-note">{en.app.demoNote}</p>}
          {!demo && <div className="rail-user"><b>{user.name}</b><span>{user.isOwner ? en.roles.owner : en.roles.clerk}</span></div>}
          {onSignOut && <Button icon="signOut" onClick={onSignOut}>{en.topbar.signOut}</Button>}
        </div>
      </aside>
      <main style={{ minWidth: 0 }}>
        <div className="topbar">
          <div className="mobile-brand">
            <span className="brand-mark" aria-hidden="true">{en.app.mark}</span>
            <b>{en.app.name}</b>
            {demo && <span className="tag">{en.app.demoBadge}</span>}
            <span className="mobile-links">
              {user.isOwner && <Link className="btn ghost" to="/settings">{en.nav.settings}</Link>}
              {onSignOut && <Button variant="ghost" onClick={onSignOut}>{en.topbar.signOut}</Button>}
            </span>
          </div>
          <span className="topbar-label" id="company-switcher-label">{en.topbar.company}</span>
          <CompanySwitcher />
          <span className="topbar-today">{en.topbar.today(formatDate(today))}</span>
        </div>
        <Outlet />
      </main>
    </div>
    <nav className="tabbar" aria-label={en.nav.menu}>{menu.map((item) => link(item, true))}</nav>
  </>
}

/** Segmented radio group (spec section 8): arrow keys move the selection, Tab leaves the group. */
function CompanySwitcher() {
  const { companies, company, setCompany, locked } = useCompany()
  const options = ['', ...companies]
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step || locked) return
    event.preventDefault()
    const next = (options.indexOf(company) + step + options.length) % options.length
    setCompany(options[next])
    buttons.current[next]?.focus()
  }

  return <div className="seg-wrap">
    <div className="seg" role="radiogroup" aria-labelledby="company-switcher-label" onKeyDown={onKeyDown}>
      {options.map((value, index) => <button key={value || 'all'} ref={(element) => { buttons.current[index] = element }}
        type="button" role="radio" aria-checked={company === value} tabIndex={company === value ? 0 : -1}
        disabled={locked} onClick={() => setCompany(value)}>
        {value || en.topbar.allCompanies}
      </button>)}
    </div>
  </div>
}
