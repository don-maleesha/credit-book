import { GoRow, Pager, TableWrap, Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import { reportRows, type AgeingPage } from '../domain/queries'
import { en } from '../i18n/en'
import { useCompany } from '../shell/company'
import { useStore } from '../store'
import { usePage } from '../store/pageSize'
import { useQuery } from '../store/query'
import { pageOrAll, PrintNote, ReportActions, ReportTabs, rowOnPage, usePrintAll, usePrintWhen } from './ReportBar'

const t = en.ageing

/**
 * Prototype vAgeing(). Shops with the most money 31 days or more late come first. The database
 * sends one page at a time with the totals for every shop; printing and Excel ask for every row.
 */
export function Ageing() {
  const store = useStore()
  const { company } = useCompany()
  const { offset, limit, setOffset } = usePage(company)
  const print = usePrintAll()
  const query = { company, ...pageOrAll(print.printing, offset, limit) }
  const result = useQuery(`ageing:${company}:${query.offset}:${query.limit}`, (queries) => queries.ageing(query), true)
  const all = print.printing && !result.loading
  usePrintWhen(print, all)
  const shop = new Map(store.customers.map((customer) => [customer.id, customer]))
  const named = (page: AgeingPage) => page.rows.flatMap(({ customer: id, buckets }) => {
    const customer = shop.get(id)
    return customer ? [{ customer, buckets, total: buckets.reduce((a, b) => a + b, 0) }] : []
  })
  const page = result.data
  const rows = page ? named(page) : []
  const totals = page?.totals ?? [0, 0, 0, 0, 0]
  const grand = totals.reduce((a, b) => a + b, 0)
  const rowClass = rowOnPage(all, offset, limit)
  const tone = (value: number, index: number) => (value && index >= 2 ? 'hot' : value && index === 1 ? 'warm' : '')

  // FR-41: the same table in Excel, every shop, with a totals row.
  const sheet = async () => {
    const every = await store.queries.ageing({ company, offset: 0, limit: reportRows })
    return [
      [t.customer, t.town, ...t.buckets, t.total],
      ...named(every).map(({ customer, buckets, total }) => [customer.name, customer.town, ...buckets.map((cents) => ({ cents })), { cents: total }]),
      [t.total, '', ...every.totals.map((cents) => ({ cents })), { cents: every.totals.reduce((a, b) => a + b, 0) }],
    ]
  }
  const pager = (top?: boolean) => <Pager offset={offset} limit={limit} total={page?.count ?? 0} onChange={setOffset} top={top} />

  return <>
    <ReportTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle(company, formatDate(store.today))}</p><PrintNote /></div>
      {(page?.count ?? 0) > 0 && <ReportActions sheet={{ file: t.file(store.today), name: t.sheet, rows: sheet }} onPrint={print.start} />}</div>
    <div className="buckets report" style={{ marginBottom: 16 }}>{totals.map((value, index) =>
      <div key={index} className={`bucket ${tone(value, index)}`}>
        <div className="k">{t.buckets[index]}</div><div className="v">{formatMoney(value)}</div>
        <div className="tag">{t.ofTotal(grand ? Math.round(value / grand * 100) : 0)}</div></div>)}</div>
    <section className="panel" aria-label={t.title} aria-busy={result.loading}>{!page ? <Waiting error={result.error} retry={result.retry} /> : page.count === 0 ? <div className="empty">{en.app.noAgeing}</div> : <>{pager(true)}<TableWrap><table>
      <thead><tr><th>{t.customer}</th>{t.buckets.map((name) => <th key={name} className="r">{name}</th>)}<th className="r">{t.total}</th></tr></thead>
      <tbody>{rows.map(({ customer, buckets, total }, index) => <GoRow key={customer.id} className={rowClass(index)} to={`/customers/${encodeURIComponent(customer.id)}`}>
        <td><b style={{ fontWeight: 600 }}>{customer.name}</b><span className="sub">{customer.town}</span></td>
        {buckets.map((value, index) => <td key={index} className={`r ${!value ? 'zero' : index >= 2 ? 'heat2' : index === 1 ? 'heat1' : ''}`}>
          {value ? formatMoney(value) : en.common.none}</td>)}
        <td className="r mono">{formatMoney(total)}</td>
      </GoRow>)}</tbody>
      <tfoot><tr><td>{t.total}</td>{totals.map((value, index) => <td key={index} className="r">{formatMoney(value)}</td>)}<td className="r">{formatMoney(grand)}</td></tr></tfoot>
    </table></TableWrap>{pager()}</>}</section>
  </>
}
