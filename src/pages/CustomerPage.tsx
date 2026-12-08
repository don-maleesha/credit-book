import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Blacklisted, CoChips, DateText } from '../components/ui'
import { formatDate, formatMoney } from '../format'
import { en } from '../i18n/en'
import { ageBuckets, customerStats, inCompany, limitUsed } from '../model'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'
import { NotFound } from './NotFound'

const t = en.customer

/** Prototype vCustomer(): summary boxes, ageing and the running statement. */
export function CustomerPage() {
  const { id = '' } = useParams()
  const store = useStore()
  const { company } = useCompany()
  const workspace = useWorkspace()
  const customer = store.ledger.customers.find((item) => item.id === id)
  if (!customer) return <NotFound />

  const stats = customerStats(store.ledger, customer, company)
  const buckets = ageBuckets(stats.bills)
  const billLink = (ref: string) => {
    const bill = store.ledger.bills.find((item) => item.ref === ref)
    return bill?.no ?? ref
  }

  type Row = { d: string | null; ref: ReactNode; desc: ReactNode; dr: number; cr: number; struck?: boolean; bal?: number }
  const rows: Row[] = []
  for (const bill of stats.bills) {
    rows.push({ d: bill.date, ref: <Link to={`/bills/${encodeURIComponent(bill.ref)}`}>{bill.no}</Link>, desc: t.billLine(bill.company), dr: bill.amount, cr: 0, struck: Boolean(bill.cancelled) })
    if (bill.cancelled) rows.push({ d: bill.cancelled.on, ref: bill.no, desc: <span className="tag">{t.cancelledLine(bill.cancelled.reason)}</span>, dr: 0, cr: bill.amount })
  }
  const payments = store.ledger.payments.filter((payment) => payment.customer === id && inCompany(company)(payment))
  for (const payment of payments) {
    const numbers = payment.alloc.map((item) => billLink(item.bill)).join(', ')
    const cheque = payment.cheque
    rows.push({
      d: payment.date, ref: cheque ? t.chequeRef(cheque.no) : payment.id,
      desc: <>{cheque ? t.chequeLine(cheque.bank, numbers) : t.cashLine(numbers)}
        {cheque && cheque.status !== 'Cleared' && cheque.status !== 'Bounced' && <> <span className="tag warn">{t.notYetCleared}</span></>}</>,
      dr: 0, cr: payment.amount,
    })
    if (cheque?.status === 'Bounced') rows.push({ d: cheque.bounced ?? null, ref: t.chequeRef(cheque.no), desc: <span className="tag bad">{t.returned(cheque.reason ?? '')}</span>, dr: payment.amount, cr: 0 })
  }
  rows.sort((a, b) => ((a.d ?? '') < (b.d ?? '') ? -1 : (a.d ?? '') > (b.d ?? '') ? 1 : b.dr - a.dr))
  let balance = 0
  for (const row of rows) { balance += row.dr - row.cr; row.bal = balance }

  const uncleared = payments.filter((payment) => payment.cheque && (payment.cheque.status === 'Received' || payment.cheque.status === 'Deposited'))
  const used = limitUsed(stats.all, customer.limit)

  return <>
    <div className="crumb"><Link to="/customers">{en.nav.customers}</Link> / {customer.name}</div>
    <div className="page-head">
      <div><h1>{customer.name}</h1>
        <p>{customer.town} · {customer.owner} · {customer.phone} · {customer.route}</p>
        <p style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><span className="tag">{t.dealsWith}</span> <CoChips names={customer.companies} />
          {customer.blacklist && <Blacklisted customer={customer} reason />}
          {customer.blacklist?.on && <span className="tag">{t.blacklistedOn(formatDate(customer.blacklist.on))}</span>}</p></div>
      <span className="btn-row">
        <button type="button" className="btn" onClick={() => workspace.openEditCustomer(customer.id)}>{t.edit}</button>
        {store.user.isOwner && <button type="button" className="btn" onClick={() => workspace.openBlacklist(customer.id)}>{customer.blacklist ? t.removeBlacklist : t.blacklist}</button>}
        <button type="button" className="btn" onClick={() => workspace.openNewBill(customer.id)}>{en.common.newBill}</button>
        {stats.out > 0 && <button type="button" className="btn primary" onClick={() => workspace.openPayment({ customer: customer.id })}>{en.common.recordPayment}</button>}
      </span>
    </div>
    <div className="kpis">
      <div className="kpi"><span className="k">{t.outstanding}</span><span className="v">{formatMoney(stats.out)}</span>
        <span className="s">{t.openBills(stats.open.length)}{company ? ` · ${company}` : ''}</span></div>
      <div className="kpi bad"><span className="k">{t.overdue}</span><span className="v">{formatMoney(stats.overdue)}</span>
        <span className="s">{stats.oldest ? t.oldest(stats.oldest) : t.nothingOverdue}</span></div>
      <div className={used >= 80 ? 'kpi warn' : 'kpi'}><span className="k">{t.used}</span><span className="v">{used}%</span>
        <span className="s">{t.usedNote(formatMoney(stats.all), formatMoney(customer.limit))}</span></div>
      <div className="kpi"><span className="k">{t.notCleared}</span><span className="v">{formatMoney(uncleared.reduce((sum, payment) => sum + payment.amount, 0))}</span>
        <span className="s">{t.notClearedNote(uncleared.length, customer.days)}</span></div>
    </div>
    <section className="panel" style={{ marginBottom: 16 }}><div className="panel-h"><h2>{t.ageing}</h2><span className="tag">{t.byDays}</span></div>
      <div className="panel-b"><div className="buckets">{buckets.map((value, index) =>
        <div key={index} className={`bucket ${value && index >= 2 ? 'hot' : value && index === 1 ? 'warm' : ''}`}>
          <div className="k">{en.ageing.buckets[index]}</div><div className="v">{formatMoney(value)}</div></div>)}</div></div>
    </section>
    <section className="panel"><div className="panel-h"><h2>{t.statement}</h2><span className="tag">{company || en.topbar.allCompanies}</span></div>
      <div className="tbl-wrap"><table>
        <thead><tr><th>{t.columns.date}</th><th>{t.columns.reference}</th><th>{t.columns.details}</th><th className="r">{t.columns.debit}</th><th className="r">{t.columns.credit}</th><th className="r">{t.columns.balance}</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index} className={row.struck ? 'struck' : undefined}>
          <td><DateText value={row.d} /></td><td className="mono">{row.ref}</td><td>{row.desc}</td>
          <td className="r">{row.dr ? formatMoney(row.dr) : ''}</td>
          <td className="r" style={{ color: 'var(--ok)' }}>{row.cr ? formatMoney(row.cr) : ''}</td>
          <td className="r mono">{formatMoney(row.bal ?? 0)}</td>
        </tr>)}</tbody>
        <tfoot><tr><td colSpan={5}>{t.balanceAt(formatDate(store.today))}{uncleared.length ? t.includesCheques : ''}</td><td className="r mono">{formatMoney(balance)}</td></tr></tfoot>
      </table></div>
    </section>
  </>
}
