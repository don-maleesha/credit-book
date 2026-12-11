import { useState } from 'react'
import { Co, DateText, Pager, Pill, Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import type { Payment } from '../domain/model'
import { reportRows, type CollectionsReport } from '../domain/queries'
import type { Cell } from '../domain/sheet'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'
import { usePage } from '../store/pageSize'
import { useQuery } from '../store/query'
import { pageOrAll, PrintNote, ReportActions, ReportTabs, rowOnPage, usePrintAll, usePrintWhen } from './ReportBar'

const t = en.collections
const r = en.reports

const notCounted = (payment: Payment) => payment.reversed ? t.reversed : payment.cheque?.status === 'Bounced' ? t.returned : ''

/** FR-41: payments received in a date range, totalled by company and method, for cash reconciliation. */
export function Collections() {
  const store = useStore()
  const { company } = useCompany()
  const [from, setFrom] = useState(store.today.slice(0, 8) + '01')
  const [to, setTo] = useState(store.today)
  const filters = { company, from, to }
  const ready = Boolean(from && to && from <= to)
  const { offset, limit, setOffset } = usePage(JSON.stringify(filters))
  const print = usePrintAll()
  const query = { ...filters, ...pageOrAll(print.printing, offset, limit) }
  const result = useQuery(ready ? 'collections:' + JSON.stringify(query) : null, (queries) => queries.collections(query), true)
  const all = print.printing && !result.loading
  usePrintWhen(print, all)
  const data = result.data
  const rowClass = rowOnPage(all, offset, limit)
  const pager = (top?: boolean) => <Pager offset={offset} limit={limit} total={data?.count ?? 0} onChange={setOffset} top={top} />
  const shop = new Map(store.customers.map((customer) => [customer.id, customer]))
  const c = t.columns

  // One row per company: cash, cheques and both, counting only payments that still stand.
  const companiesOf = (totals: CollectionsReport['totals']) => [...new Set(totals.map((total) => total.company))].sort().map((name) => {
    const of = (method: 'Cash' | 'Cheque') => totals.find((total) => total.company === name && total.method === method)?.amount ?? 0
    const count = totals.filter((total) => total.company === name).reduce((sum, total) => sum + total.count, 0)
    return { name, cash: of('Cash'), cheque: of('Cheque'), count }
  })
  const byCompany = companiesOf(data?.totals ?? [])
  const sumOf = (rows: typeof byCompany) => (key: 'cash' | 'cheque' | 'count') => rows.reduce((total, row) => total + row[key], 0)
  const sum = sumOf(byCompany)

  const details = (payment: Payment) => payment.cheque ? `${payment.cheque.no} · ${payment.cheque.bank}` : ''
  const sheet = async (): Promise<Cell[][]> => {
    const every = await store.queries.collections({ ...filters, offset: 0, limit: reportRows })
    const rows = companiesOf(every.totals)
    const total = sumOf(rows)
    return [
      [c.company, t.cash, t.cheques, t.total],
      ...rows.map((row) => [row.name, { cents: row.cash }, { cents: row.cheque }, { cents: row.cash + row.cheque }]),
      [t.total, { cents: total('cash') }, { cents: total('cheque') }, { cents: total('cash') + total('cheque') }],
      [],
      [c.date, c.receipt, c.shop, c.company, c.method, c.details, c.status, c.amount],
      ...every.rows.map((payment) => [payment.date ?? '', payment.id, shop.get(payment.customer)?.name ?? payment.customer, payment.company,
        payment.method, details(payment), notCounted(payment) || (payment.cheque?.status ?? ''), { cents: payment.amount }]),
    ]
  }

  return <>
    <ReportTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle(formatDate(from), formatDate(to), company)}</p><PrintNote /></div>
      {ready && data && data.count > 0 && <ReportActions sheet={{ file: t.file(from, to), name: t.sheet, rows: sheet }} onPrint={print.start} />}</div>
    <section className="panel" aria-label={t.title} aria-busy={result.loading}>
      <div className="toolbar">
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{r.from}
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{r.to}
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
      </div>
      {!ready ? <div className="empty">{t.empty}</div> : !data ? <Waiting error={result.error} retry={result.retry} /> : data.count === 0 ? <div className="empty">{t.empty}</div> : <>
        <div className="tbl-wrap"><table>
          <thead><tr><th>{c.company}</th><th className="r">{t.cash}</th><th className="r">{t.cheques}</th><th className="r">{t.total}</th></tr></thead>
          <tbody>{byCompany.map((row) => <tr key={row.name}>
            <td><Co name={row.name} /><span className="sub">{t.count(row.count)}</span></td>
            <td className="r mono">{formatMoney(row.cash)}</td><td className="r mono">{formatMoney(row.cheque)}</td>
            <td className="r mono">{formatMoney(row.cash + row.cheque)}</td></tr>)}</tbody>
          <tfoot><tr><td>{t.total}<span className="sub">{t.count(sum('count'))}</span></td><td className="r">{formatMoney(sum('cash'))}</td>
            <td className="r">{formatMoney(sum('cheque'))}</td><td className="r">{formatMoney(sum('cash') + sum('cheque'))}</td></tr></tfoot>
        </table></div>
        <p className="tag" style={{ margin: '8px 16px' }}>{t.notCounted}</p>
        {pager(true)}
        <div className="tbl-wrap"><table>
          <thead><tr><th>{c.date}</th><th>{c.receipt}</th><th>{c.shop}</th><th>{c.company}</th><th>{c.method}</th><th>{c.details}</th><th>{c.status}</th><th className="r">{c.amount}</th></tr></thead>
          <tbody>{data.rows.map((payment, index) => {
            const customer = shop.get(payment.customer)
            const skipped = notCounted(payment)
            return <tr key={payment.id} className={rowClass(index, skipped ? 'struck' : undefined)}>
              <td><DateText value={payment.date} /></td>
              <td className="mono">{payment.id}</td>
              <td className="wrap">{customer?.name ?? payment.customer}<span className="sub">{customer?.town}</span></td>
              <td><Co name={payment.company} /></td>
              <td>{payment.method}</td>
              <td className="mono">{details(payment) || en.common.none}</td>
              <td>{skipped ? <span className="tag">{skipped}</span> : payment.cheque ? <Pill status={payment.cheque.status} /> : en.common.none}</td>
              <td className="r mono">{formatMoney(payment.amount)}</td>
            </tr>
          })}</tbody>
        </table></div>
        {pager()}
      </>}
    </section>
  </>
}
