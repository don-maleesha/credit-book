import { Link, useNavigate } from 'react-router'
import { formatDate, formatMoney } from '../domain/format'
import { en } from '../i18n/en'
import { daysBetween, inCompany, initials, sumBalance } from '../domain/model'
import { useCompany } from '../shell/company'
import { useWorkspace } from '../shell/workspace'
import { useStore } from '../store'

const t = en.dashboard

/** Prototype vDashboard(), with its two header buttons (New bill, Record payment). */
export function Dashboard() {
  const store = useStore()
  const { company, companies, setCompany } = useCompany()
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const { today, ledger } = store
  const scoped = inCompany(company)

  const bills = ledger.bills.filter(scoped)
  const open = bills.filter((bill) => bill.balance > 0)
  const overdue = open.filter((bill) => bill.status === 'Overdue')
  // Reversed payments no longer count (FR-35).
  const payments = ledger.payments.filter((payment) => !payment.reversed && scoped(payment))
  const cheques = payments.filter((payment) => payment.cheque)
  const ready = cheques.filter((payment) => payment.cheque!.status === 'Received' && payment.cheque!.date && daysBetween(payment.cheque!.date, today) <= 0)
  // A returned cheque already presented again needs no more attention.
  const bounced = cheques.filter((payment) => payment.cheque!.status === 'Bounced' && !cheques.some((other) => other.cheque!.redepositOf === payment.id))
  const month = Number(today.slice(5, 7)) - 1
  const monthKey = today.slice(0, 7)
  const collected = payments.reduce((total, payment) => {
    const day = payment.cheque ? (payment.cheque.status === 'Cleared' ? payment.cheque.cleared : null) : payment.date
    return day?.startsWith(monthKey) ? total + payment.amount : total
  }, 0)
  const total = sumBalance(open)
  const late = sumBalance(overdue)
  const notDue = total - late
  const waiting = cheques.filter((payment) => payment.cheque!.status === 'Received' || payment.cheque!.status === 'Deposited')
    .reduce((sum, payment) => sum + payment.amount, 0)
  const worst = [...overdue].sort((a, b) => b.late - a.late).slice(0, 5)
  const amountOf = (list: typeof cheques) => list.reduce((sum, payment) => sum + payment.amount, 0)
  const customer = (id: string) => ledger.customers.find((item) => item.id === id)

  const todo = [
    { n: overdue.length, tone: 'bad', title: t.overdueBills, text: overdue.length ? t.toFollowUp(formatMoney(late)) : t.nothingOverdue,
      go: () => { workspace.setBillFilter('Overdue'); navigate('/bills') }, to: '/bills' },
    ...(store.can.cheques ? [
      { n: ready.length, tone: 'warn', title: t.chequesToBank, text: ready.length ? t.readyToDeposit(formatMoney(amountOf(ready))) : t.noneReady,
        go: () => { workspace.setChequeTab('Received'); navigate('/cheques') }, to: '/cheques' },
      { n: bounced.length, tone: bounced.length ? 'bad' : 'ok', title: t.bouncedCheques, text: bounced.length ? t.toCollectAgain(formatMoney(amountOf(bounced))) : t.allClear,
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
        <div className="side-stat"><span>{t.collectedIn(month)}</span><b>{formatMoney(collected)}</b></div>
        <div className="side-stat"><span>{t.chequesWaiting}</span><b>{formatMoney(waiting)}</b></div>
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
        const own = ledger.bills.filter((bill) => bill.company === name && bill.balance > 0)
        const ownLate = own.filter((bill) => bill.status === 'Overdue')
        return <button key={name} type="button" className="cocard" onClick={() => setCompany(name)}>
          <span className="name">{name}</span>
          <span className="amt">{formatMoney(sumBalance(own))}</span>
          <span className="od">{ownLate.length ? <><b>{formatMoney(sumBalance(ownLate))}</b>{t.overdueSuffix}</> : t.nothingOverdue}</span>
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
  </div>
}

