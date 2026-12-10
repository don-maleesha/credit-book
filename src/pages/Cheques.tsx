import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { Co, DateText, Pager, Pill, Waiting } from '../components/ui'
import { formatMoney, formatShortDate } from '../domain/format'
import { en } from '../i18n/en'
import { daysBetween, type Payment } from '../domain/model'
import { pageSize } from '../domain/queries'
import { useCompany } from '../shell/company'
import { useWorkspace, type ChequeTab } from '../shell/workspace'
import { useStore } from '../store'
import { useQuery } from '../store/query'
import { ChequeActions } from './ChequeActions'

const t = en.cheques
const tabs: ChequeTab[] = ['Received', 'Deposited', 'Cleared', 'Bounced', 'All']

/** Prototype vCheques(). */
export function Cheques() {
  const store = useStore()
  const { company } = useCompany()
  const { chequeTab, setChequeTab } = useWorkspace()
  // NFR-1: one page at a time. A reversed cheque no longer counts (FR-35); it is listed only under All, struck through.
  const signature = company + '|' + chequeTab
  const [page, setPage] = useState({ signature, offset: 0 })
  const offset = page.signature === signature ? page.offset : 0
  const query = { company, tab: chequeTab, offset, limit: pageSize }
  const result = useQuery('cheques:' + JSON.stringify(query), (queries) => queries.cheques(query), true)
  const data = result.data
  const list = data?.rows ?? []
  const c = t.columns

  return <>
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle}</p></div></div>
    <section className="panel" aria-label={t.title}>
      <div className="toolbar">
        <div className="chips">{tabs.map((tab) =>
          <button key={tab} type="button" className={chequeTab === tab ? 'chip on' : 'chip'} aria-pressed={chequeTab === tab} onClick={() => setChequeTab(tab)}>
            {t.tabs[tab]}<b>{data?.counts[tab] ?? 0}</b>
          </button>)}</div>
        <span className="tag" style={{ marginLeft: 'auto' }}>{t.inView(formatMoney(data?.amount ?? 0))}</span>
        {chequeTab === 'Received' && <Link to="/bank-run" className="btn sm">{en.bankRun.link}</Link>}
      </div>
      {!data ? <Waiting error={result.error} retry={result.retry} /> : list.length ? <><div className="tbl-wrap"><table>
        <thead><tr><th>{c.date}</th><th>{c.cheque}</th><th>{c.customer}</th><th>{c.company}</th><th>{c.bills}</th><th className="r">{c.amount}</th><th>{c.status}</th><th /></tr></thead>
        <tbody>{list.map((payment) => {
          const cheque = payment.cheque!
          const shop = store.customers.find((item) => item.id === payment.customer)
          return <tr key={payment.id} className={payment.reversed ? 'struck' : undefined}>
            <td className="wrap"><DateText value={cheque.date} /><span className="sub"><ChequeNote payment={payment} today={store.today} /></span></td>
            <td className="mono">{cheque.no}<span className="sub" style={{ fontWeight: 400 }}>{cheque.branch ? t.branch(cheque.bank, cheque.branch) : cheque.bank}</span>
              {cheque.redepositOf && <span className="sub" style={{ fontWeight: 400 }}>{t.redepositOf(cheque.redepositOf)}</span>}</td>
            <td className="wrap">{shop?.name}<span className="sub">{shop?.town}</span></td>
            <td><Co name={payment.company} /></td>
            <td>{payment.alloc.map((item, index) =>
              <Fragment key={item.bill}>{index > 0 && ', '}<Link to={`/bills/${encodeURIComponent(item.bill)}`}>{item.no ?? item.bill}</Link></Fragment>)}</td>
            <td className="r mono">{formatMoney(payment.amount)}</td>
            <td>{payment.reversed ? <span className="tag" title={payment.reversed.reason}>{t.reversed}</span> : <Pill status={cheque.status} />}</td>
            <td className="r"><ChequeActions payment={payment} /></td>
          </tr>
        })}</tbody>
      </table></div>
      <Pager offset={offset} limit={pageSize} total={data.counts[chequeTab]} onChange={(next) => setPage({ signature, offset: next })} /></> : <div className="empty">{t.empty}</div>}
    </section>
  </>
}

function ChequeNote({ payment, today }: { payment: Payment; today: string }) {
  const cheque = payment.cheque!
  if (cheque.status === 'Received') {
    if (!cheque.date) return null
    const days = daysBetween(cheque.date, today)
    if (days > 0) return <>{days === 1 ? t.tomorrow : t.inDays(days)}</>
    if (days === 0) return <span className="tag warn">{t.today}</span>
    return <span className="tag bad">{t.readyAgo(-days)}</span>
  }
  if (cheque.status === 'Deposited') return cheque.deposited ? <>{t.depositedOn(formatShortDate(cheque.deposited))}</> : null
  if (cheque.status === 'Cleared') return cheque.cleared ? <>{t.clearedOn(formatShortDate(cheque.cleared))}</> : null
  return <><span className="tag bad">{t.bouncedOn(cheque.reason ?? '', formatShortDate(cheque.bounced))}</span>
    {cheque.redepositedAs && <> <span className="tag ok">{t.presentedAgain(cheque.redepositedAs)}</span></>}</>
}
