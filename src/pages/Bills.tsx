import { useState } from 'react'
import { Co, Dash, GoRow, LateTag, Pill } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { inCompany, type Bill, type Customer } from '../domain/model'
import { useCompany } from '../shell/company'
import { useWorkspace, type BillFilter } from '../shell/workspace'
import { useStore } from '../store'

const t = en.bills
const filters: BillFilter[] = ['All', 'Pending', 'Partly paid', 'Overdue', 'Paid', 'Cancelled']

/** Prototype vBills() and fillBills(). Search matches both bill numbers and the shop (FR-11/12); route and bill-date filters (FR-15). */
export function Bills() {
  const store = useStore()
  const { company } = useCompany()
  const workspace = useWorkspace()
  const customers = store.ledger.customers
  const [route, setRoute] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const q = workspace.billSearch.trim().toLowerCase()
  const base = store.ledger.bills.filter(inCompany(company)).filter((bill) => {
    if (from && bill.date < from) return false
    if (to && bill.date > to) return false
    const shop = customers.find((item) => item.id === bill.customer)
    if (route && shop?.route !== route) return false
    if (!q) return true
    return [bill.no, bill.ref, shop?.name ?? '', shop?.town ?? ''].some((value) => value.toLowerCase().includes(q))
  })
  const list = base.filter((bill) => workspace.billFilter === 'All' || bill.status === workspace.billFilter)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))

  return <>
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
      <span className="btn-row">
        <button type="button" className="btn" onClick={() => workspace.openNewBill()}>{en.common.newBill}</button>
        <button type="button" className="btn primary" onClick={() => workspace.openPayment()}>{en.common.recordPayment}</button>
      </span></div>
    <section className="panel" aria-label={t.title}>
      <div className="toolbar">
        <input className="search" type="search" placeholder={t.search} aria-label={t.searchLabel}
          value={workspace.billSearch} onChange={(event) => workspace.setBillSearch(event.target.value)} />
        <div className="chips">{filters.map((filter) =>
          <button key={filter} type="button" className={workspace.billFilter === filter ? 'chip on' : 'chip'} aria-pressed={workspace.billFilter === filter}
            onClick={() => workspace.setBillFilter(filter)}>
            {t.filters[filter]}<b>{filter === 'All' ? base.length : base.filter((bill) => bill.status === filter).length}</b>
          </button>)}</div>
      </div>
      <div className="toolbar">
        {store.routes.length > 0 && <select aria-label={t.route} value={route} onChange={(event) => setRoute(event.target.value)}>
          <option value="">{t.allRoutes}</option>
          {store.routes.map((name) => <option key={name}>{name}</option>)}
        </select>}
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{t.from}
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{t.to}
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        {(route || from || to) && <button type="button" className="btn sm" onClick={() => { setRoute(''); setFrom(''); setTo('') }}>{t.clear}</button>}
      </div>
      <BillTable bills={list} customers={customers} />
    </section>
  </>
}

/** Prototype billTable(). The Bill no column shows the printed number with the system reference under it (SRS). */
export function BillTable({ bills, customers }: { bills: Bill[]; customers: Customer[] }) {
  const c = t.columns
  if (!bills.length) return <div className="empty">{t.empty}</div>
  return <div className="tbl-wrap"><table>
    <thead><tr><th>{c.no}</th><th>{c.customer}</th><th>{c.company}</th><th>{c.date}</th><th>{c.due}</th>
      <th className="r">{c.amount}</th><th className="r">{c.received}</th><th className="r">{c.balance}</th><th>{c.status}</th></tr></thead>
    <tbody>{bills.map((bill) => {
      const shop = customers.find((item) => item.id === bill.customer)
      return <GoRow key={bill.ref} to={`/bills/${encodeURIComponent(bill.ref)}`} className={bill.status === 'Cancelled' ? 'struck' : undefined}>
        <td className="mono">{bill.no}<span className="sub" style={{ fontWeight: 400 }}>{bill.ref}</span></td>
        <td className="wrap">{shop?.name}<span className="sub">{shop?.town}</span></td>
        <td className="wrap"><Co name={bill.company} /></td>
        <td>{formatDate(bill.date)}</td>
        <td className="wrap">{formatDate(bill.due)}<span className="sub"><LateTag bill={bill} /></span></td>
        <td className="r mono">{formatMoney(bill.amount)}</td>
        <td className="r">{bill.paid ? formatMoney(bill.paid) : <Dash />}</td>
        <td className="r mono">{bill.balance ? formatMoney(bill.balance) : <Dash />}</td>
        <td className="wrap"><Pill status={bill.status} />{bill.bounced && bill.balance > 0 && <span className="sub tag bad">{en.common.chequeBounced}</span>}</td>
      </GoRow>
    })}</tbody>
  </table></div>
}
