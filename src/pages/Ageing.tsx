import { GoRow, usePagedRows, Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'
import { useQuery } from '../store/query'
import { PrintNote, ReportActions, ReportTabs } from './ReportBar'

const t = en.ageing

/** Prototype vAgeing(). Shops with the most money 31 days or more late come first. */
export function Ageing() {
  const store = useStore()
  const { company } = useCompany()
  const result = useQuery('ageing:' + company, (queries) => queries.ageing(company), true)
  const shop = new Map(store.customers.map((customer) => [customer.id, customer]))
  const rows = (result.data ?? [])
    .flatMap(({ customer: id, buckets }) => {
      const customer = shop.get(id)
      return customer ? [{ customer, buckets, total: buckets.reduce((a, b) => a + b, 0) }] : []
    })
    .filter((row) => row.total > 0)
    .sort((a, b) => (b.buckets[4] + b.buckets[3] + b.buckets[2]) - (a.buckets[4] + a.buckets[3] + a.buckets[2]) || b.total - a.total)
  const totals = [0, 0, 0, 0, 0]
  rows.forEach((row) => row.buckets.forEach((value, index) => { totals[index] += value }))
  const grand = totals.reduce((a, b) => a + b, 0)
  const paged = usePagedRows(rows.length, company)
  const tone = (value: number, index: number) => (value && index >= 2 ? 'hot' : value && index === 1 ? 'warm' : '')

  // FR-41: the same table in Excel, with a totals row.
  const sheet = () => [
    [t.customer, t.town, ...t.buckets, t.total],
    ...rows.map(({ customer, buckets, total }) => [customer.name, customer.town, ...buckets.map((cents) => ({ cents })), { cents: total }]),
    [t.total, '', ...totals.map((cents) => ({ cents })), { cents: grand }],
  ]

  return <>
    <ReportTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle(company, formatDate(store.today))}</p><PrintNote /></div>
      {rows.length > 0 && <ReportActions sheet={{ file: t.file(store.today), name: t.sheet, rows: sheet }} />}</div>
    <div className="buckets report" style={{ marginBottom: 16 }}>{totals.map((value, index) =>
      <div key={index} className={`bucket ${tone(value, index)}`}>
        <div className="k">{t.buckets[index]}</div><div className="v">{formatMoney(value)}</div>
        <div className="tag">{t.ofTotal(grand ? Math.round(value / grand * 100) : 0)}</div></div>)}</div>
    <section className="panel" aria-label={t.title}>{!result.data ? <Waiting error={result.error} retry={result.retry} /> : rows.length === 0 ? <div className="empty">{en.app.noAgeing}</div> : <>{paged.pagerTop}<div className="tbl-wrap"><table>
      <thead><tr><th>{t.customer}</th>{t.buckets.map((name) => <th key={name} className="r">{name}</th>)}<th className="r">{t.total}</th></tr></thead>
      <tbody>{rows.map(({ customer, buckets, total }, index) => <GoRow key={customer.id} className={paged.rowClass(index)} to={`/customers/${encodeURIComponent(customer.id)}`}>
        <td><b style={{ fontWeight: 600 }}>{customer.name}</b><span className="sub">{customer.town}</span></td>
        {buckets.map((value, index) => <td key={index} className={`r ${!value ? 'zero' : index >= 2 ? 'heat2' : index === 1 ? 'heat1' : ''}`}>
          {value ? formatMoney(value) : en.common.none}</td>)}
        <td className="r mono">{formatMoney(total)}</td>
      </GoRow>)}</tbody>
      <tfoot><tr><td>{t.total}</td>{totals.map((value, index) => <td key={index} className="r">{formatMoney(value)}</td>)}<td className="r">{formatMoney(grand)}</td></tr></tfoot>
    </table></div>{paged.pager}</>}</section>
  </>
}
