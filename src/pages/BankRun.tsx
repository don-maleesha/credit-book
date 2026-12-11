import { useState } from 'react'
import { Co, DateText, Pager, TableWrap, Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import type { Payment } from '../domain/model'
import { reportRows } from '../domain/queries'
import type { Cell } from '../domain/sheet'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'
import { usePage } from '../store/pageSize'
import { useQuery } from '../store/query'
import { pageOrAll, PrintNote, ReportActions, ReportTabs, rowOnPage, usePrintAll, usePrintWhen } from './ReportBar'

const t = en.bankRun

/** FR-42: the cheques in hand to take to the bank, earliest cheque date first, a page at a time from the database. */
export function BankRun() {
  const store = useStore()
  const { company } = useCompany()
  const [upTo, setUpTo] = useState(store.today)
  const date = upTo || store.today
  const filters = { company, upTo: date }
  const { offset, limit, setOffset } = usePage(JSON.stringify(filters))
  const print = usePrintAll()
  const query = { ...filters, ...pageOrAll(print.printing, offset, limit) }
  const result = useQuery('bankRun:' + JSON.stringify(query), (queries) => queries.bankRun(query), true)
  const all = print.printing && !result.loading
  usePrintWhen(print, all)
  const list = result.data?.rows ?? []
  const count = result.data?.count ?? 0
  const total = result.data?.amount ?? 0
  const rowClass = rowOnPage(all, offset, limit)
  const shop = new Map(store.customers.map((customer) => [customer.id, customer]))
  const c = t.columns

  const sheet = async (): Promise<Cell[][]> => {
    const every = await store.queries.bankRun({ ...filters, offset: 0, limit: reportRows })
    return [
    [c.date, c.cheque, c.bank, c.shop, c.company, c.receipt, c.amount],
    ...every.rows.map((payment: Payment) => [payment.cheque!.date ?? '', payment.cheque!.no, payment.cheque!.branch ? `${payment.cheque!.bank}, ${payment.cheque!.branch}` : payment.cheque!.bank,
      shop.get(payment.customer)?.name ?? payment.customer, payment.company, payment.id, { cents: payment.amount }]),
    [en.collections.total, '', '', '', '', '', { cents: every.amount }],
    ]
  }
  const pager = (top?: boolean) => <Pager offset={offset} limit={limit} total={count} onChange={setOffset} top={top} />

  return <>
    <ReportTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle(formatDate(date), company)}</p><PrintNote /></div>
      {count > 0 && <ReportActions sheet={{ file: t.file(date), name: t.sheet, rows: sheet }} onPrint={print.start} />}</div>
    <section className="panel" aria-label={t.title} aria-busy={result.loading}>
      <div className="toolbar">
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{t.upTo}
          <input type="date" value={upTo} onChange={(event) => setUpTo(event.target.value)} /></label>
        {result.data && <span className="tag" style={{ marginLeft: 'auto' }}>{t.total(count, formatMoney(total))}</span>}
      </div>
      {!result.data ? <Waiting error={result.error} retry={result.retry} /> : count === 0 ? <div className="empty">{t.empty}</div> : <>{pager(true)}<TableWrap><table>
        <thead><tr><th>{c.date}</th><th>{c.cheque}</th><th>{c.bank}</th><th>{c.shop}</th><th>{c.company}</th><th>{c.receipt}</th><th className="r">{c.amount}</th></tr></thead>
        <tbody>{list.map((payment, index) => {
          const cheque = payment.cheque!
          const customer = shop.get(payment.customer)
          return <tr key={payment.id} className={rowClass(index)}>
            <td><DateText value={cheque.date} /></td>
            <td className="mono">{cheque.no}</td>
            <td className="wrap">{cheque.bank}{cheque.branch && <span className="sub">{cheque.branch}</span>}</td>
            <td className="wrap">{customer?.name ?? payment.customer}<span className="sub">{customer?.town}</span></td>
            <td><Co name={payment.company} /></td>
            <td className="mono">{payment.id}</td>
            <td className="r mono">{formatMoney(payment.amount)}</td>
          </tr>
        })}</tbody>
        <tfoot><tr><td colSpan={6}>{t.total(count, '')}</td><td className="r">{formatMoney(total)}</td></tr></tfoot>
      </table></TableWrap>{pager()}</>}
    </section>
  </>
}
