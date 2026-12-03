import { NavLink, Outlet } from 'react-router'
import { Icon, type IconName } from '../components/Icon'
import { Button } from '../components/ui'
import { formatDate } from '../format'
import { en } from '../i18n/en'
import { useCompany } from './company'

export type MenuBadges = Partial<Record<'bills' | 'cheques', number>>

type MenuItem = { to: string; label: string; icon: IconName; badge?: keyof MenuBadges; ownerOnly?: boolean }

// UX-1: at most 5 to 6 items. Settings is shown to the owner only.
const menu: MenuItem[] = [
  { to: '/', label: en.nav.home, icon: 'home' },
  { to: '/bills', label: en.nav.bills, icon: 'bills', badge: 'bills' },
  { to: '/customers', label: en.nav.customers, icon: 'customers' },
  { to: '/cheques', label: en.nav.cheques, icon: 'cheques', badge: 'cheques' },
  { to: '/reports', label: en.nav.reports, icon: 'reports' },
  { to: '/settings', label: en.nav.settings, icon: 'settings', ownerOnly: true },
]

export function AppShell({ today, isOwner, demo, badges = {}, onSignOut }: {
  today: string
  isOwner: boolean
  demo?: boolean
  badges?: MenuBadges
  onSignOut?: () => void
}) {
  const items = menu.filter((item) => !item.ownerOnly || isOwner)
  const link = (item: MenuItem) => {
    const count = item.badge ? badges[item.badge] : undefined
    return <NavLink key={item.to} to={item.to} end={item.to === '/'}
      className={({ isActive }) => (isActive ? 'active' : undefined)}>
      <Icon name={item.icon} />
      <span>{item.label}</span>
      {count ? <span className="badge" aria-label={`${count} need attention`}>{count}</span> : null}
    </NavLink>
  }

  return <>
    <div className="app">
      <aside className="rail">
        <NavLink to="/" className="brand" aria-label={en.app.name}>
          <span className="brand-mark" aria-hidden="true">{en.app.mark}</span>
          <b>{en.app.name}</b>
        </NavLink>
        <nav className="nav" aria-label={en.nav.menu}>{items.map(link)}</nav>
        <div className="rail-foot">
          {demo && <p className="rail-note">{en.app.demoNote}</p>}
          {onSignOut && <Button icon="signOut" onClick={onSignOut}>{en.topbar.signOut}</Button>}
        </div>
      </aside>
      <main style={{ minWidth: 0 }}>
        <div className="topbar">
          <div className="mobile-brand">
            <span className="brand-mark" aria-hidden="true">{en.app.mark}</span>
            <b>{en.app.name}</b>
            {demo && <span className="tag">{en.app.demoBadge}</span>}
            {onSignOut && <Button variant="ghost" icon="signOut" onClick={onSignOut}>{en.topbar.signOut}</Button>}
          </div>
          <CompanySwitcher />
          <span className="topbar-today">{en.topbar.today(formatDate(today))}</span>
        </div>
        <Outlet />
      </main>
    </div>
    <nav className="tabbar" aria-label={en.nav.menu}>{items.map(link)}</nav>
  </>
}

function CompanySwitcher() {
  const { companies, company, setCompany, locked } = useCompany()
  const options = [{ value: '', label: en.topbar.allCompanies }, ...companies.map((name) => ({ value: name, label: name }))]
  return <>
    <span className="topbar-label" id="company-switcher-label">{en.topbar.company}</span>
    <div className="seg-wrap">
      <div className="seg" role="group" aria-labelledby="company-switcher-label">
        {options.map((option) => <button key={option.value || 'all'} type="button" disabled={locked}
          aria-pressed={company === option.value} onClick={() => setCompany(option.value)}>
          {option.label}
        </button>)}
      </div>
    </div>
  </>
}
