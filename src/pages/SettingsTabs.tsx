import { NavLink } from 'react-router'
import { en } from '../i18n/en'

const t = en.settingsTabs

/** The owner's Settings pages, as tabs under the one Settings menu item. */
export function SettingsTabs() {
  const tabs: [string, string][] = [['/settings', t.general], ['/settings/users', t.users], ['/settings/opening', t.opening], ['/settings/audit', t.audit]]
  return <nav className="chips report-tabs no-print" aria-label={t.label}>
    {tabs.map(([to, label]) => <NavLink key={to} to={to} end className={({ isActive }) => (isActive ? 'chip on' : 'chip')}>{label}</NavLink>)}
  </nav>
}
