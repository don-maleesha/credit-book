import { useState } from 'react'
import { Blacklisted, CoChips, Dash, GoRow } from '../components/ui'
import { formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { customerStats, dealsWith, limitUsed } from '../domain/model'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'

const t = en.customers

/** Prototype vCustomers(), with the FR-32 Blacklisted tag. */
export function Customers() {
  const store = useStore()
  const { company } = useCompany()
  const workspace = useWorkspace()
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase()
  // FR-6: search by name or town as you type.
  const rows = store.ledger.customers.filter((customer) => dealsWith(customer, company))
    .filter((customer) => !needle || customer.name.toLowerCase().includes(needle) || customer.town.toLowerCase().includes(needle))
    .map((customer) => ({ customer, ...customerStats(store.ledger, customer, company) }))
    .sort((a, b) => b.out - a.out)
  const c = t.columns

  return <>
    <div className="page-head"><div><h1>{t.title}</h1><p>{company ? t.subtitleCompany(rows.length, company) : t.subtitleAll}</p></div>
      <button type="button" className="btn primary" onClick={() => workspace.openNewCustomer()}>{en.common.newCustomer}</button></div>
    <section className="panel" aria-label={t.title}>
      {store.ledger.customers.length > 0 && <div className="toolbar">
        <input className="search" type="search" placeholder={t.search} aria-label={t.searchLabel} value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>}
      {rows.length === 0 ? <div className="empty">{needle ? t.noMatch(search.trim()) : en.app.noCustomers}</div> : <div className="tbl-wrap"><table>
      <thead><tr><th>{c.shop}</th><th>{c.companies}</th><th>{c.route}</th><th className="r">{c.outstanding}</th><th className="r">{c.overdue}</th><th>{c.oldest}</th><th>{c.used}</th></tr></thead>
      <tbody>{rows.map(({ customer, out, overdue, oldest, all }) => {
        const used = limitUsed(all, customer.limit)
        return <GoRow key={customer.id} to={`/customers/${encodeURIComponent(customer.id)}`}>
          <td><b style={{ fontWeight: 600 }}>{customer.name}</b>{customer.blacklist && <> <Blacklisted customer={customer} /></>}
            <span className="sub">{customer.town} · {customer.phone}</span></td>
          <td style={{ whiteSpace: 'normal', minWidth: 200, maxWidth: 260 }}><CoChips names={customer.companies} /></td>
          <td>{customer.route}</td>
          <td className="r mono">{out ? formatMoney(out) : <Dash />}</td>
          <td className="r mono" style={{ color: overdue ? 'var(--bad)' : 'inherit' }}>{overdue ? formatMoney(overdue) : <Dash />}</td>
          <td>{oldest ? <span className={`tag ${oldest > 30 ? 'bad' : 'warn'}`}>{t.days(oldest)}</span> : <span className="tag">{t.none}</span>}</td>
          <td><div className="usage"><div className="track"><i style={{ width: `${Math.min(used, 100)}%`, background: used >= 100 ? 'var(--bad)' : used >= 80 ? 'var(--warn)' : 'var(--accent)' }} /></div>
            <span>{used}%</span></div><span className="sub">{t.of(formatMoney(all), formatMoney(customer.limit))}</span></td>
        </GoRow>
      })}</tbody>
    </table></div>}</section>
  </>
}
