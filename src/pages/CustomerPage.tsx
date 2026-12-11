import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Blacklisted, CoChips, DateText, Pager, TableWrap, Waiting } from '../components/ui'
import { usePage } from '../store/pageSize'
import { useToast } from '../components/Toast'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { ageBuckets, customerStats, inCompany, limitUsed, shopCredit } from '../domain/model'
import type { StatementLine } from '../domain/statement'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'
import { useQuery } from '../store/query'
import { NotFound } from './NotFound'
import { pageOrAll, PrintNote, ReportActions, rowOnPage, usePrintAll, usePrintWhen } from './ReportBar'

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
  const { offset, limit, setOffset } = usePage(id + '|' + company + '|' + from + '|' + to)
  // NFR-1: just this shop's bills and payments, in every company.
  const result = useQuery('customer:' + id, (queries) => queries.customer(id))
  // The statement comes from the database a page at a time; printing asks for every line.
  const print = usePrintAll()
  const query = { customer: id, company, from, to, ...pageOrAll(print.printing, offset, limit) }
  const lines = useQuery('statement:' + JSON.stringify(query), (queries) => queries.statement(query), true)
  const all = print.printing && !lines.loading
  usePrintWhen(print, all)
  const customer = store.customers.find((item) => item.id === id)
  if (!customer) return <NotFound />
  const ledger = result.data
  if (!ledger) return <section className="panel"><Waiting error={result.error} retry={result.retry} /></section>

  const stats = customerStats(ledger, customer, company)
  const buckets = ageBuckets(stats.bills)
  const statement = lines.data
  const end = to || store.today
  const rowClass = rowOnPage(all, offset, limit)
  const pager = (top?: boolean) => <Pager offset={offset} limit={limit} total={statement?.count ?? 0} onChange={setOffset} top={top} />
  const tagged = (className: string, text: string) => <span className={className}>{text}</span>
  // FR-33, FR-35: what each kind of line says; cancelled and reversed lines stay, struck through (BR-6).
  const line = (row: StatementLine) => {
    const bills = row.bills.join(', ')
    switch (row.kind) {
      case 'bill': return { ref: <Link to={`/bills/${encodeURIComponent(row.id)}`}>{row.billNo}</Link>, desc: t.billLine(row.company) }
      case 'creditNote': return { ref: row.id, desc: <>{t.creditNoteLine(row.reason ?? '')} · {row.billNo}</> }
      case 'noteCancelled': return { ref: row.id, desc: tagged('tag bad', t.noteCancelledLine(row.reason ?? '')) }
      case 'billCancelled': return { ref: row.billNo, desc: tagged('tag', t.cancelledLine(row.reason ?? '')) }
      case 'billRestored': return { ref: row.billNo, desc: tagged('tag', t.restoredLine(row.reason ?? '')) }
      case 'payment': return {
        ref: row.chequeNo ? t.chequeRef(row.chequeNo) : row.id,
        desc: <>{row.chequeNo ? t.chequeLine(row.bank ?? '', bills) : row.opening ? t.openingLine(bills) : t.cashLine(bills)}
          {row.uncleared && <> <span className="tag warn">{t.notYetCleared}</span></>}</>,
      }
      case 'reversal': return { ref: row.id, desc: tagged('tag bad', t.reversedLine(row.reason ?? '')) }
      case 'returned': return { ref: t.chequeRef(row.chequeNo ?? ''), desc: tagged('tag bad', t.returned(row.reason ?? '')) }
    }
  }

  const payments = ledger.payments.filter((payment) => payment.customer === id && inCompany(company)(payment))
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
      <ReportActions onPrint={print.start} /></div>
      <div className="toolbar">
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{en.reports.from}
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{en.reports.to}
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        {(from || to) && <button type="button" className="btn sm" onClick={() => { setFrom(''); setTo('') }}>{t.clearDates}</button>}
      </div>
      {!statement ? <Waiting error={lines.error} retry={lines.retry} /> : <>
        {pager(true)}
        <TableWrap aria-busy={lines.loading}><table>
          <thead><tr><th>{t.columns.date}</th><th>{t.columns.reference}</th><th>{t.columns.details}</th><th className="r">{t.columns.debit}</th><th className="r">{t.columns.credit}</th><th className="r">{t.columns.balance}</th></tr></thead>
          <tbody>{from && (offset === 0 || all) && <tr className={offset === 0 ? undefined : 'off-page'}><td><DateText value={from} /></td><td /><td><b style={{ fontWeight: 600 }}>{t.broughtForward}</b></td><td /><td />
            <td className="r mono">{formatMoney(statement.opening)}</td></tr>}
            {statement.rows.map((row, index) => {
              const { ref, desc } = line(row)
              return <tr key={row.kind + row.id + index} className={rowClass(index, row.struck ? 'struck' : undefined)}>
                <td><DateText value={row.date} /></td><td className="mono">{ref}</td><td>{desc}</td>
                <td className="r">{row.debit ? formatMoney(row.debit) : ''}</td>
                <td className="r" style={{ color: 'var(--ok)' }}>{row.credit ? formatMoney(row.credit) : ''}</td>
                <td className="r mono">{formatMoney(row.balance)}</td>
              </tr>
            })}</tbody>
          <tfoot><tr><td colSpan={5}>{t.balanceAt(formatDate(end))}{statement.uncleared ? t.includesCheques : ''}</td><td className="r mono">{formatMoney(statement.closing)}</td></tr></tfoot>
        </table></TableWrap>
        {pager()}
      </>}
    </section>
  </>
}
