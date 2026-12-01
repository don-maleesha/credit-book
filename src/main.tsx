import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '@supabase/supabase-js'
import { demoAllocations, demoBills, demoDate } from './demo'
import { companies, sriLankaDate, summarize, type Company } from './ledger'
import { client, incompleteConfig, loadDashboard, saveCashPayment, type Snapshot } from './supabase'
import { CashPaymentForm } from './CashPaymentForm'
import { previewCashPayment, type CashPayment } from './cash'
import './styles.css'

const money = new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' })
const formatMoney = (minorUnits: number) => money.format(minorUnits / 100)
const formatDate = (value: string) => value.split('-').reverse().join('/')

function Dashboard({ bills, allocations, today, recordPayment }: Snapshot & {
  today: string
  recordPayment: (payment: CashPayment) => Promise<string>
}) {
  const [company, setCompany] = useState<Company | ''>('')
  const [paymentScope, setPaymentScope] = useState<{ shop: string; company: Company }>()
  const [receipt, setReceipt] = useState('')
  const { rows, outstanding, overdue, uncleared } = summarize(bills, allocations, today, company)
  const payableBills = rows.filter((row) =>
    row.shop === paymentScope?.shop && row.company === paymentScope.company && row.balance > 0)

  return <>
    <div className="toolbar">
      <h1>Collections</h1>
      <label>Company
        <select value={company} disabled={Boolean(paymentScope)} onChange={(event) => setCompany(event.target.value as Company | '')}>
          <option value="">All companies</option>
          {companies.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
    </div>
    <dl className="totals">
      <div><dt>Outstanding</dt><dd>{formatMoney(outstanding)}</dd></div>
      <div><dt>Overdue</dt><dd>{formatMoney(overdue)}</dd></div>
      <div><dt>Uncleared cheques</dt><dd>{formatMoney(uncleared)}</dd></div>
    </dl>
    {receipt && <p role="status">Cash payment recorded. Receipt {receipt}.</p>}
    {paymentScope && <CashPaymentForm bills={payableBills} today={today} formatMoney={formatMoney}
      onClose={() => setPaymentScope(undefined)}
      onSave={async (payment) => {
        const reference = await recordPayment(payment)
        setReceipt(reference)
        setPaymentScope(undefined)
      }} />}
    <section aria-labelledby="bills-heading">
      <h2 id="bills-heading">Bills</h2>
      {rows.length === 0 ? <p>No bills to display.</p> :
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Bills">
          <table>
            <thead><tr><th>Bill</th><th>Shop</th><th>Company</th><th>Due date</th><th>Status</th><th>Balance</th><th>Payment</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.reference}>
              <th scope="row">{row.reference}</th><td>{row.shop}</td><td>{row.company}</td>
              <td>{formatDate(row.dueDate)}</td><td>{row.status}</td><td>{formatMoney(row.balance)}</td>
              <td>{row.balance > 0 && <button disabled={Boolean(paymentScope)} onClick={() => {
                setReceipt('')
                setPaymentScope({ shop: row.shop, company: row.company })
              }}>Record cash</button>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  </>
}

function DemoDashboard() {
  const [allocations, setAllocations] = useState(demoAllocations)
  const [count, setCount] = useState(0)

  async function recordPayment(payment: CashPayment) {
    const { rows } = summarize(demoBills, allocations, demoDate, payment.company)
    const preview = previewCashPayment(rows.filter((row) => row.shop === payment.shop), payment.billReferences, payment.amount)
    if (preview.remaining) throw new Error('Payment exceeds the selected balances.')
    setAllocations([...allocations, ...preview.allocations.map((allocation) => ({ ...allocation, state: 'cash' as const }))])
    setCount(count + 1)
    return `DEMO-${count + 1}`
  }

  return <Dashboard bills={demoBills} allocations={allocations} today={demoDate} recordPayment={recordPayment} />
}

function SignIn() {
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || pending) return
    const form = new FormData(event.currentTarget)
    setPending(true)
    setMessage('')
    try {
      const { error } = await client.auth.signInWithPassword({
        email: String(form.get('email')), password: String(form.get('password')),
      })
      if (error) setMessage('Sign-in failed. Check your credentials and try again.')
    } catch {
      setMessage('Could not reach the sign-in service. Try again.')
    } finally {
      setPending(false)
    }
  }

  return <section className="sign-in">
    <h1>Staff sign-in</h1>
    <form onSubmit={signIn}>
      <label>Email<input required name="email" type="email" autoComplete="username" /></label>
      <label>Password<input required name="password" type="password" autoComplete="current-password" /></label>
      <button disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      {message && <p role="alert">{message}</p>}
    </form>
  </section>
}

function StaffDashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    loadDashboard().then(
      (data) => { if (current) setSnapshot(data) },
      () => { if (current) setFailed(true) },
    )
    return () => { current = false }
  }, [attempt])

  if (failed) return <><p role="alert">Could not load the ledger. Check your staff access or try again.</p>
    <button onClick={() => { setFailed(false); setAttempt(attempt + 1) }}>Retry</button></>
  if (!snapshot) return <p role="status">Loading ledger…</p>
  return <Dashboard {...snapshot} today={sriLankaDate(new Date())} recordPayment={async (payment) => {
    const receipt = await saveCashPayment(payment)
    setAttempt((value) => value + 1)
    return receipt
  }} />
}

function App() {
  const [session, setSession] = useState<Session | null | undefined>()
  const [signOutFailed, setSignOutFailed] = useState(false)

  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setSignOutFailed(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  async function signOut() {
    try {
      const result = await client?.auth.signOut({ scope: 'local' })
      setSignOutFailed(Boolean(result?.error))
    } catch {
      setSignOutFailed(true)
    }
  }

  return <>
    <header><div className="shell topbar">
      <strong>Credit Book</strong>
      {session && <button onClick={signOut}>Sign out</button>}
      {!client && !incompleteConfig && <span>Demo data</span>}
    </div></header>
    <main className="shell">
      {signOutFailed && <p role="alert">Could not sign out. Try again.</p>}
      {incompleteConfig ? <p role="alert">Set both Supabase environment variables.</p>
        : !client ? <DemoDashboard />
        : session === undefined ? <p role="status">Checking session…</p>
        : session ? <StaffDashboard key={session.user.id} /> : <SignIn />}
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
