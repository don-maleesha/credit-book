import { useState } from 'react'
import { Co, DateText, usePagedRows, Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import type { Cell } from '../domain/sheet'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'
import { useQuery } from '../store/query'
import { PrintNote, ReportActions, ReportTabs } from './ReportBar'

const t = en.bankRun

/** FR-42: the cheques in hand to take to the bank, earliest cheque date first. */
export function BankRun() {
  const store = useStore()
  const { company } = useCompany()
  const [upTo, setUpTo] = useState(store.today)
  const date = upTo || store.today
  const query = { company, upTo: date }
  const result = useQuery('bankRun:' + JSON.stringify(query), (queries) => queries.bankRun(query), true)
  const list = result.data ?? []
  const total = list.reduce((sum, payment) => sum + payment.amount, 0)
  const paged = usePagedRows(list.length, JSON.stringify(query))
  const shop = new Map(store.customers.map((customer) => [customer.id, customer]))
  const c = t.columns

  const sheet = (): Cell[][] => [
    [c.date, c.cheque, c.bank, c.shop, c.company, c.receipt, c.amount],
    ...list.map((payment) => [payment.cheque!.date ?? '', payment.cheque!.no, payment.cheque!.branch ? `${payment.cheque!.bank}, ${payment.cheque!.branch}` : payment.cheque!.bank,
      shop.get(payment.customer)?.name ?? payment.customer, payment.company, payment.id, { cents: payment.amount }]),
    [en.collections.total, '', '', '', '', '', { cents: total }],
  ]

  return <>
    <ReportTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle(formatDate(date), company)}</p><PrintNote /></div>
      {list.length > 0 && <ReportActions sheet={{ file: t.file(date), name: t.sheet, rows: sheet }} />}</div>
    <section className="panel" aria-label={t.title}>
      <div className="toolbar">
        <label className="tag" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{t.upTo}
          <input type="date" value={upTo} onChange={(event) => setUpTo(event.target.value)} /></label>
        {result.data && <span className="tag" style={{ marginLeft: 'auto' }}>{t.total(list.length, formatMoney(total))}</span>}
      </div>
      {!result.data ? <Waiting error={result.error} retry={result.retry} /> : list.length === 0 ? <div className="empty">{t.empty}</div> : <>{paged.pagerTop}<div className="tbl-wrap"><table>
        <thead><tr><th>{c.date}</th><th>{c.cheque}</th><th>{c.bank}</th><th>{c.shop}</th><th>{c.company}</th><th>{c.receipt}</th><th className="r">{c.amount}</th></tr></thead>
        <tbody>{list.map((payment, index) => {
          const cheque = payment.cheque!
          const customer = shop.get(payment.customer)
          return <tr key={payment.id} className={paged.rowClass(index)}>
            <td><DateText value={cheque.date} /></td>
            <td className="mono">{cheque.no}</td>
            <td className="wrap">{cheque.bank}{cheque.branch && <span className="sub">{cheque.branch}</span>}</td>
            <td className="wrap">{customer?.name ?? payment.customer}<span className="sub">{customer?.town}</span></td>
            <td><Co name={payment.company} /></td>
            <td className="mono">{payment.id}</td>
            <td className="r mono">{formatMoney(payment.amount)}</td>
          </tr>
        })}</tbody>
        <tfoot><tr><td colSpan={6}>{t.total(list.length, '')}</td><td className="r">{formatMoney(total)}</td></tr></tfoot>
      </table></div>{paged.pager}</>}
    </section>
  </>
}
