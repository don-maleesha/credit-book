import { Link, useNavigate } from 'react-router'
import { Waiting } from '../components/ui'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { initials } from '../domain/model'
import { scopeSummary } from '../domain/queries'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'
import { useQuery } from '../store/query'

const t = en.dashboard

/** Prototype vDashboard(), with its two header buttons (New bill, Record payment). */
export function Dashboard() {
  const store = useStore()
  const { company, companies, setCompany } = useCompany()
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const { today } = store
  const summary = useQuery('summary', (queries) => queries.summary(), true)
  const rows = summary.data ?? []
  const scoped = scopeSummary(rows, company)
  const month = Number(today.slice(5, 7)) - 1
  const total = scoped.outstanding
  const late = scoped.overdue
  const notDue = total - late
  const worst = scoped.followUp
  const customer = (id: string) => store.customers.find((item) => item.id === id)

  const todo = [
    { n: scoped.overdueBills, tone: 'bad', title: t.overdueBills, text: scoped.overdueBills ? t.toFollowUp(formatMoney(late)) : t.nothingOverdue,
      go: () => { workspace.setBillFilter('Overdue'); navigate('/bills') }, to: '/bills' },
    ...(store.can.cheques ? [
      { n: scoped.ready, tone: 'warn', title: t.chequesToBank, text: scoped.ready ? t.readyToDeposit(formatMoney(scoped.readyAmount)) : t.noneReady,
        go: () => { workspace.setChequeTab('Received'); navigate('/cheques') }, to: '/cheques' },
      { n: scoped.bounced, tone: scoped.bounced ? 'bad' : 'ok', title: t.bouncedCheques, text: scoped.bounced ? t.toCollectAgain(formatMoney(scoped.bouncedAmount)) : t.allClear,
        go: () => { workspace.setChequeTab('Bounced'); navigate('/cheques') }, to: '/cheques' },
    ] : []),
  ]

  return <div className="dash">
    <div className="page-head hello" style={{ margin: 0 }}>
      <div><h1>{t.greeting(new Date().getHours())}</h1><p>{formatDate(today)} · {company || t.allCompanies(companies.length)}</p></div>
      <span className="btn-row">
        <button type="button" className="btn" onClick={() => workspace.openNewBill()}>{en.common.newBill}</button>
        <button type="button" className="btn primary" onClick={() => workspace.openPayment()}>{en.common.recordPayment}</button>
      </span>
    </div>

    {!summary.data ? <section className="panel"><Waiting error={summary.error} retry={summary.retry} /></section> : <>
    <section className="hero" aria-label={t.moneyToCollect}>
      <div className="hero-main">
        <span className="eyebrow">{t.moneyToCollect}</span>
        <span className="big">{formatMoney(total)}</span>
        <div className="split" aria-hidden="true">
          <i style={{ width: `${total ? notDue / total * 100 : 0}%`, background: 'var(--bar-a)' }} />
          <i style={{ width: `${total ? late / total * 100 : 0}%`, background: 'var(--bar-b)' }} />
        </div>
        <div className="split-legend">
          <div><span><i style={{ background: 'var(--bar-a)' }} />{t.notYetDue}</span><b>{formatMoney(notDue)}</b></div>
          <div><span><i style={{ background: 'var(--bar-b)' }} />{t.overdue}</span><b>{formatMoney(late)}</b></div>
        </div>
      </div>
      <div className="hero-side">
        <div className="side-stat"><span>{t.collectedIn(month)}</span><b>{formatMoney(scoped.collected)}</b></div>
        <div className="side-stat"><span>{t.chequesWaiting}</span><b>{formatMoney(scoped.waiting)}</b></div>
      </div>
    </section>

    <section><div className="sec-h"><h2>{t.needsAttention}</h2></div>
      <div className="todo">{todo.map((item) =>
        <a key={item.title} href={item.to} onClick={(event) => { event.preventDefault(); item.go() }}>
          <span className={`n ${item.tone}`}>{item.n}</span>
          <span className="t"><b>{item.title}</b><span>{item.text}</span></span>
          <span className="go" aria-hidden="true">›</span>
        </a>)}</div>
    </section>

    {!company && <section><div className="sec-h"><h2>{t.byCompany}</h2></div>
      <div className="cos">{companies.map((name) => {
        const own = scopeSummary(rows, name)
        return <button key={name} type="button" className="cocard" onClick={() => setCompany(name)}>
          <span className="name">{name}</span>
          <span className="amt">{formatMoney(own.outstanding)}</span>
          <span className="od">{own.overdueBills ? <><b>{formatMoney(own.overdue)}</b>{t.overdueSuffix}</> : t.nothingOverdue}</span>
        </button>
      })}</div>
    </section>}

    <section><div className="sec-h"><h2>{t.followUpFirst}</h2>
      <Link to="/bills" onClick={() => workspace.setBillFilter('Overdue')}>{t.allOverdue}</Link></div>
      <div className="panel">{worst.length ? <ul className="follow">{worst.map((bill) => {
        const shop = customer(bill.customer)
        const go = () => navigate(`/bills/${encodeURIComponent(bill.ref)}`)
        return <li key={bill.ref} tabIndex={0} onClick={go} onKeyDown={(event) => { if (event.key === 'Enter') go() }}>
          <span className="avatar" aria-hidden="true">{initials(shop?.name ?? '')}</span>
          <span className="who"><b>{shop?.name}</b><span>{shop?.town} · {bill.no} · {bill.company} · {shop?.phone}</span></span>
          <span className="amt">{formatMoney(bill.balance)}<span>{en.common.daysLate(bill.late)}</span></span>
        </li>
      })}</ul> : <div className="empty">{t.noOverdue}</div>}</div>
    </section>
    </>}
  </div>
}

