import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router'
import { formatDate, formatMoney } from '../format'
import { en } from '../i18n/en'
import { Icon, type IconName } from './Icon'

/* ---------- Text ---------- */

export function MoneyText({ value, className }: { value: number; className?: string }) {
  return <span className={['money', className].filter(Boolean).join(' ')}>{formatMoney(value)}</span>
}

export function DateText({ value }: { value: string | null | undefined }) {
  if (!value) return null
  return <time dateTime={value}>{formatDate(value)}</time>
}

/* ---------- Buttons ---------- */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger' | 'ghost'
  size?: 'default' | 'big'
  icon?: IconName
}

export function Button({ variant = 'default', size = 'default', icon, className, children, type = 'button', ...rest }: ButtonProps) {
  const classes = ['btn', variant !== 'default' && variant, size === 'big' && 'big', className].filter(Boolean).join(' ')
  return <button type={type} className={classes} {...rest}>{icon && <Icon name={icon} />}{children}</button>
}

/* ---------- KPI tile ---------- */

export function KpiTile({ label, value, sub, tone }: {
  label: string
  value: ReactNode
  sub?: ReactNode
  tone?: 'bad' | 'warn'
}) {
  return <div className={['kpi', tone].filter(Boolean).join(' ')}>
    <span className="kpi-label">{label}</span>
    <span className="kpi-value">{value}</span>
    {sub && <span className="kpi-sub">{sub}</span>}
  </div>
}

/* ---------- Panel ---------- */

export function Panel({ title, titleId, viewAll, actions, children, className }: {
  title?: string
  titleId?: string
  viewAll?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return <section className={['panel', className].filter(Boolean).join(' ')} aria-labelledby={title ? titleId : undefined}>
    {(title || actions || viewAll) && <div className="panel-h">
      {title && <h2 id={titleId}>{title}</h2>}
      {actions}
      {viewAll && <Link to={viewAll}>{en.common.viewAll} ›</Link>}
    </div>}
    {children}
  </section>
}

/* ---------- Status pill (UX-5: colour plus a word, never colour alone) ---------- */

export type Status =
  | 'Paid' | 'Partly paid' | 'Pending' | 'Overdue' | 'Cancelled'
  | 'In hand' | 'Deposited' | 'Cleared' | 'Bounced'

export type Tone = 'ok' | 'info' | 'neutral' | 'warn' | 'bad' | 'struck'

const statusTones: Record<Status, Tone> = {
  Paid: 'ok', Cleared: 'ok',
  'Partly paid': 'info',
  Pending: 'neutral', 'In hand': 'neutral',
  Deposited: 'warn',
  Overdue: 'bad', Bounced: 'bad',
  Cancelled: 'struck',
}

export function statusTone(status: Status): Tone {
  return statusTones[status]
}

export function StatusPill({ status }: { status: Status }) {
  return <span className={`pill ${statusTone(status)}`}>{status}</span>
}

export function BlacklistedTag() {
  return <span className="blacklisted">{en.status.blacklisted}</span>
}

/* ---------- Company chip (plain text, no logos) ---------- */

export function CompanyChip({ name }: { name: string }) {
  return <span className="co">{name}</span>
}

export function CompanyChips({ names }: { names: string[] }) {
  return <span className="co-list">{names.map((name) => <CompanyChip key={name} name={name} />)}</span>
}

/* ---------- Table ---------- */

/** A table that scrolls inside its own box, never the page (layout rule for phones). */
export function Table({ label, children }: { label: string; children: ReactNode }) {
  return <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
    <table>{children}</table>
  </div>
}

/* ---------- Filter chips ---------- */

export type ChipOption<T extends string> = { value: T; label: string; count?: number }

export function Chips<T extends string>({ label, options, value, onChange }: {
  label: string
  options: ChipOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return <div className="chips" role="group" aria-label={label}>
    {options.map((option) => <button key={option.value} type="button" className="chip"
      aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
      {option.label}{option.count !== undefined && <b>{option.count}</b>}
    </button>)}
  </div>
}

/* ---------- Search box ---------- */

export function SearchBox({ label, value, onChange, placeholder }: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return <label className="search">
    <span className="visually-hidden">{label}</span>
    <Icon name="search" />
    <input type="search" value={value} placeholder={placeholder ?? label} autoComplete="off"
      onChange={(event) => onChange(event.target.value)} />
  </label>
}

/* ---------- Placeholder for pages not built yet ---------- */

export function ComingSoon({ title }: { title: string }) {
  return <div className="page">
    <div className="page-head"><h1>{title}</h1></div>
    <Panel><p className="empty">{en.common.comingSoon}</p></Panel>
  </div>
}
