import { useState } from 'react'
import { Blacklisted, CoChips, Dash, GoRow, Pager, Waiting } from '../components/ui'
import { formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { dealsWith, limitUsed } from '../domain/model'
import { pageSize } from '../domain/queries'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'
import { useQuery, useSettled } from '../store/query'

const t = en.customers

/** Prototype vCustomers(), with the FR-32 Blacklisted tag. */
export function Customers() {
  const store = useStore()
  const { company } = useCompany()
  const workspace = useWorkspace()
  const [search, setSearch] = useState('')
  const needle = useSettled(search).trim()
  // FR-6: search by name or town as you type. NFR-1: one page at a time, most owed first.
  const signature = company + '|' + needle
  const [page, setPage] = useState({ signature, offset: 0 })
  const offset = page.signature === signature ? page.offset : 0
  const query = { company, search: needle, offset, limit: pageSize }
  const result = useQuery('customers:' + JSON.stringify(query), (queries) => queries.customers(query), true)
  const shop = new Map(store.customers.map((customer) => [customer.id, customer]))
  const rows = (result.data?.rows ?? []).flatMap((row) => {
    const customer = shop.get(row.id)
    return customer ? [{ customer, ...row }] : []
  })
  const total = result.data?.total ?? 0
  const c = t.columns

  return <>
    <div className="page-head"><div><h1>{t.title}</h1><p>{company ? t.subtitleCompany(store.customers.filter((customer) => dealsWith(customer, company)).length, company) : t.subtitleAll}</p></div>
      <button type="button" className="btn primary" onClick={() => workspace.openNewCustomer()}>{en.common.newCustomer}</button></div>
    <section className="panel" aria-label={t.title}>
      {store.customers.length > 0 && <div className="toolbar">
        <input className="search" type="search" placeholder={t.search} aria-label={t.searchLabel} value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>}
      {!result.data ? <Waiting error={result.error} retry={result.retry} />
        : rows.length === 0 ? <div className="empty">{needle ? t.noMatch(needle) : en.app.noCustomers}</div> : <><div className="tbl-wrap"><table>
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
    </table></div>
    <Pager offset={offset} limit={pageSize} total={total} onChange={(next) => setPage({ signature, offset: next })} /></>}</section>
  </>
}
