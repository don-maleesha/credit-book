import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Blacklisted, CoChips, DateText, pageOf, Waiting } from '../components/ui'
import { usePage } from '../store/pageSize'
import { useToast } from '../components/Toast'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { ageBuckets, customerStats, inCompany, limitUsed, shopCredit } from '../domain/model'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'
import { useQuery } from '../store/query'
import { NotFound } from './NotFound'
import { PrintNote, ReportActions } from './ReportBar'

const t = en.customer

/** Prototype vCustomer(): summary boxes, ageing and the running statement. */
export function CustomerPage() {
  const { id = '' } = useParams()
  const store = useStore()
  const { company } = useCompany()
  const workspace = useWorkspace()
  const toast = useToast()
  const [applying, setApplying] = useState('')
  // FR-40: the statement for a date range; empty means from the first line, or up to today.
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const page = usePage(id + '|' + company + '|' + from + '|' + to)
  // NFR-1: just this shop's bills and payments, in every company.
  const result = useQuery('customer:' + id, (queries) => queries.customer(id))
  const customer = store.customers.find((item) => item.id === id)
  if (!customer) return <NotFound />
  const ledger = result.data
  if (!ledger) return <section className="panel"><Waiting error={result.error} retry={result.retry} /></section>

  const stats = customerStats(ledger, customer, company)
  const buckets = ageBuckets(stats.bills)
  const billLink = (ref: string) => {
    const bill = ledger.bills.find((item) => item.ref === ref)
    return bill?.no ?? ref
  }

  // step orders lines on the same day: bills, then payments, then what follows them (cancelled, reversed, returned).
  type Row = { d: string | null; step: 0 | 1 | 2; ref: ReactNode; desc: ReactNode; dr: number; cr: number; struck?: boolean; bal?: number }
  const rows: Row[] = []
  for (const bill of stats.bills) {
    rows.push({ d: bill.date, step: 0, ref: <Link to={`/bills/${encodeURIComponent(bill.ref)}`}>{bill.no}</Link>, desc: t.billLine(bill.company), dr: bill.amount, cr: 0, struck: Boolean(bill.cancelled) })
    // FR-33: a credit note is a credit line; a cancelled one stays, struck through, with a debit line (BR-6).
    for (const note of bill.notes) {
      rows.push({ d: note.date, step: 1, ref: note.id, desc: <>{t.creditNoteLine(note.reason)} · {bill.no}</>, dr: 0, cr: note.amount, struck: Boolean(note.cancelled) })
      if (note.cancelled) rows.push({ d: note.cancelled.on, step: 2, ref: note.id, desc: <span className="tag bad">{t.noteCancelledLine(note.cancelled.reason)}</span>, dr: note.amount, cr: 0 })
    }
    if (bill.cancelled) rows.push({ d: bill.cancelled.on, step: 2, ref: bill.no, desc: <span className="tag">{t.cancelledLine(bill.cancelled.reason)}</span>, dr: 0, cr: bill.amount })
  }
  const payments = ledger.payments.filter((payment) => payment.customer === id && inCompany(company)(payment))
  for (const payment of payments) {
    const numbers = payment.alloc.map((item) => billLink(item.bill)).join(', ')
    const cheque = payment.cheque
    rows.push({
      // FR-47: an opening payment has no date of its own; it sits under the bill it was paid on.
      d: payment.opening ? ledger.bills.find((bill) => bill.ref === payment.alloc[0]?.bill)?.date ?? null : payment.date,
      step: 1, ref: cheque ? t.chequeRef(cheque.no) : payment.id,
      desc: <>{cheque ? t.chequeLine(cheque.bank, numbers) : payment.opening ? t.openingLine(numbers) : t.cashLine(numbers)}
        {cheque && !payment.reversed && cheque.status !== 'Cleared' && cheque.status !== 'Bounced' && <> <span className="tag warn">{t.notYetCleared}</span></>}</>,
      dr: 0, cr: payment.amount, struck: Boolean(payment.reversed),
    })
    // FR-35: a reversal adds the amount back; the payment stays, struck through (BR-6).
    if (payment.reversed && cheque?.status !== 'Bounced') rows.push({ d: payment.reversed.on, step: 2, ref: payment.id, desc: <span className="tag bad">{t.reversedLine(payment.reversed.reason)}</span>, dr: payment.amount, cr: 0 })
    if (cheque?.status === 'Bounced') rows.push({ d: cheque.bounced ?? null, step: 2, ref: t.chequeRef(cheque.no), desc: <span className="tag bad">{t.returned(cheque.reason ?? '')}</span>, dr: payment.amount, cr: 0 })
  }
  rows.sort((a, b) => ((a.d ?? '') < (b.d ?? '') ? -1 : (a.d ?? '') > (b.d ?? '') ? 1 : a.step - b.step))
  let balance = 0
  for (const row of rows) { balance += row.dr - row.cr; row.bal = balance }
  // Lines before the range fold into one opening balance; lines after it are left out.
  const before = from ? rows.filter((row) => (row.d ?? '') < from) : []
  const opening = before.length ? before[before.length - 1].bal ?? 0 : 0
  const shown = rows.filter((row) => (!from || (row.d ?? '') >= from) && (!to || (row.d ?? '') <= to))
  const closing = (to ? rows.filter((row) => (row.d ?? '') <= to) : rows).at(-1)?.bal ?? 0
  const end = to || store.today
  const paged = pageOf(page, shown.length)

  const uncleared = payments.filter((payment) => payment.cheque && !payment.reversed && (payment.cheque.status === 'Received' || payment.cheque.status === 'Deposited'))
  const used = limitUsed(stats.all, customer.limit)
  // FR-34: credit per company, offered against that company's open bills.
  const credits = customer.companies.filter((name) => !company || name === company)
    .map((name) => ({ name, amount: shopCredit(ledger.payments, customer.id, name), open: stats.bills.some((bill) => bill.company === name && bill.balance > 0) }))
    .filter((item) => item.amount > 0)
  async function applyCredit(name: string) {
    setApplying(name)
    try {
      toast(t.creditApplied(formatMoney(await store.applyCredit(customer!.id, name))))
    } catch (error) {
      toast(error instanceof Error ? error.message : en.forms.failed)
    } finally {
      setApplying('')
    }
  }

  return <>
    <div className="crumb no-print"><Link to="/customers">{en.nav.customers}</Link> / {customer.name}</div>
    <div className="page-head">
      <div><h1>{customer.name}</h1>
        <p>{customer.town} · {customer.owner} · {customer.phone} · {customer.route}</p>
        <p style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><span className="tag">{t.dealsWith}</span> <CoChips names={customer.companies} />
          {customer.blacklist && <Blacklisted customer={customer} reason />}
          {customer.blacklist?.on && <span className="tag">{t.blacklistedOn(formatDate(customer.blacklist.on))}</span>}</p>
        <PrintNote />
        {credits.map((item) => <p key={item.name} className="no-print" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="tag ok">{t.credit(formatMoney(item.amount), item.name)}</span>
          {item.open && <button type="button" className="btn sm" disabled={applying === item.name} aria-label={t.applyCreditLabel(item.name)} onClick={() => applyCredit(item.name)}>{t.applyCredit}</button>}
        </p>)}</div>
      <span className="btn-row no-print">
        <button type="button" className="btn" onClick={() => workspace.openEditCustomer(customer.id)}>{t.edit}</button>
        {store.user.isOwner && <button type="button" className="btn" onClick={() => workspace.openBlacklist(customer.id)}>{customer.blacklist ? t.removeBlacklist : t.blacklist}</button>}
        <button type="button" className="btn" onClick={() => workspace.openNewBill(customer.id)}>{en.common.newBill}</button>
        {stats.out > 0 && <button type="button" className="btn primary" onClick={() => workspace.openPayment({ customer: customer.id })}>{en.common.recordPayment}</button>}
      </span>
    </div>
    <div className="kpis no-print">
      <div className="kpi"><span className="k">{t.outstanding}</span><span className="v">{formatMoney(stats.out)}</span>
        <span className="s">{t.openBills(stats.open.length)}{company ? ` · ${company}` : ''}</span></div>
      <div className="kpi bad"><span className="k">{t.overdue}</span><span className="v">{formatMoney(stats.overdue)}</span>
        <span className="s">{stats.oldest ? t.oldest(stats.oldest) : t.nothingOverdue}</span></div>
      <div className={used >= 80 ? 'kpi warn' : 'kpi'}><span className="k">{t.used}</span><span className="v">{used}%</span>
        <span className="s">{t.usedNote(formatMoney(stats.all), formatMoney(customer.limit))}</span></div>
      <div className="kpi"><span className="k">{t.notCleared}</span><span className="v">{formatMoney(uncleared.reduce((sum, payment) => sum + payment.amount, 0))}</span>
        <span className="s">{t.notClearedNote(uncleared.length, customer.days)}</span></div>
    </div>
    <section className="panel no-print" style={{ marginBottom: 16 }}><div className="panel-h"><h2>{t.ageing}</h2><span className="tag">{t.byDays}</span></div>
      <div className="panel-b"><div className="buckets">{buckets.map((value, index) =>
        <div key={index} className={`bucket ${value && index >= 2 ? 'hot' : value && index === 1 ? 'warm' : ''}`}>
          <div className="k">{en.ageing.buckets[index]}</div><div className="v">{formatMoney(value)}</div></div>)}</div></div>
    </section>
    <section className="panel"><div className="panel-h"><h2>{t.statement}</h2>
      <span className="tag">{company || en.topbar.allCompanies} · {t.period(formatDate(from), formatDate(to))}</span>
      <ReportActions /></div>
      <div className="toolbar">
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{en.reports.from}
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{en.reports.to}
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        {(from || to) && <button type="button" className="btn sm" onClick={() => { setFrom(''); setTo('') }}>{t.clearDates}</button>}
      </div>
      {paged.pagerTop}
      <div className="tbl-wrap"><table>
        <thead><tr><th>{t.columns.date}</th><th>{t.columns.reference}</th><th>{t.columns.details}</th><th className="r">{t.columns.debit}</th><th className="r">{t.columns.credit}</th><th className="r">{t.columns.balance}</th></tr></thead>
        <tbody>{from && <tr className={paged.first ? undefined : 'off-page'}><td><DateText value={from} /></td><td /><td><b style={{ fontWeight: 600 }}>{t.broughtForward}</b></td><td /><td />
          <td className="r mono">{formatMoney(opening)}</td></tr>}
          {shown.map((row, index) => <tr key={index} className={paged.rowClass(index, row.struck ? 'struck' : undefined)}>
          <td><DateText value={row.d} /></td><td className="mono">{row.ref}</td><td>{row.desc}</td>
          <td className="r">{row.dr ? formatMoney(row.dr) : ''}</td>
          <td className="r" style={{ color: 'var(--ok)' }}>{row.cr ? formatMoney(row.cr) : ''}</td>
          <td className="r mono">{formatMoney(row.bal ?? 0)}</td>
        </tr>)}</tbody>
        <tfoot><tr><td colSpan={5}>{t.balanceAt(formatDate(end))}{uncleared.some((payment) => !to || (payment.date ?? '') <= to) ? t.includesCheques : ''}</td><td className="r mono">{formatMoney(closing)}</td></tr></tfoot>
      </table></div>
      {paged.pager}
    </section>
  </>
}
