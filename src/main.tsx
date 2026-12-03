import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '@supabase/supabase-js'
import { demoAllocations, demoBills, demoDate } from './demo'
import { companies, sriLankaDate, summarize, type Company } from './ledger'
import { addBill, addCustomer, client, incompleteConfig, loadCatalog, loadDashboard, saveCashPayment, type Snapshot } from './supabase'
import { CashPaymentForm } from './CashPaymentForm'
import { previewCashPayment, type CashPayment } from './cash'
import { EntryForm } from './EntryForm'
import { dueDate, type BillInput, type Catalog, type CustomerInput } from './catalog'
import './styles.css'

const money = new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' })
const formatMoney = (minorUnits: number) => money.format(minorUnits / 100)
const formatDate = (value: string) => value.split('-').reverse().join('/')

function Dashboard({ bills, allocations, today, recordPayment, catalog, saveShop, saveBill }: Snapshot & {
  today: string
  recordPayment: (payment: CashPayment) => Promise<string>
  catalog: Catalog
  saveShop: (input: CustomerInput) => Promise<void>
  saveBill: (input: BillInput) => Promise<string>
}) {
  const [company, setCompany] = useState<Company | ''>('')
  const [paymentScope, setPaymentScope] = useState<{ shop: string; company: Company; customerId?: number | null }>()
  const [entry, setEntry] = useState<'shop' | 'bill'>()
  const [notice, setNotice] = useState('')
  const [shopSearch, setShopSearch] = useState('')
  const [receipt, setReceipt] = useState('')
  const { rows, outstanding, overdue, uncleared } = summarize(bills, allocations, today, company)
  const payableBills = rows.filter((row) =>
    row.shop === paymentScope?.shop && row.company === paymentScope.company &&
    (row.customerId ?? null) === (paymentScope.customerId ?? null) && row.balance > 0)
  const busy = Boolean(entry || paymentScope)
  const selectedCompany = catalog.companies.find((item) => item.name === company)
  const query = shopSearch.trim().toLowerCase()
  const visibleShops = catalog.customers.filter((shop) =>
    (!selectedCompany || shop.companyIds.includes(selectedCompany.id)) &&
    [shop.shop, shop.town, shop.route].some((field) => field.toLowerCase().includes(query)))

  return <>
    <div className="toolbar">
      <h1>Collections</h1>
      <label>Company
        <select value={company} disabled={busy} onChange={(event) => setCompany(event.target.value)}>
          <option value="">All companies</option>
          {catalog.companies.map(({ id, name }) => <option key={id}>{name}</option>)}
        </select>
      </label>
    </div>
    <div className="payment-actions entry-actions">
      <button disabled={busy} onClick={() => { setNotice(''); setEntry('shop') }}>Add shop</button>
      <button disabled={busy || !catalog.customers.length} onClick={() => { setNotice(''); setEntry('bill') }}>New bill</button>
    </div>
    <dl className="totals">
      <div><dt>Outstanding</dt><dd>{formatMoney(outstanding)}</dd></div>
      <div><dt>Overdue</dt><dd>{formatMoney(overdue)}</dd></div>
      <div><dt>Uncleared cheques</dt><dd>{formatMoney(uncleared)}</dd></div>
    </dl>
    {receipt && <p role="status">Cash payment recorded. Receipt {receipt}.</p>}
    {notice && <p role="status">{notice}</p>}
    {entry && <EntryForm mode={entry} catalog={catalog} company={company} today={today}
      rows={company ? summarize(bills, allocations, today, '').rows : rows}
      formatMoney={formatMoney} saveShop={saveShop} saveBill={saveBill}
      onSaved={(message) => { setNotice(message); setEntry(undefined) }}
      onClose={() => setEntry(undefined)} />}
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
              <th scope="row">{row.reference}{row.billNo && <><br /><small>Printed {row.billNo}</small></>}</th>
              <td>{row.shop}{row.customerId && <><br /><small>{catalog.customers.find((item) => item.id === row.customerId)?.town}</small></>}</td><td>{row.company}</td>
              <td>{formatDate(row.dueDate)}</td><td>{row.status}</td><td>{formatMoney(row.balance)}</td>
              <td>{row.balance > 0 && <button disabled={busy} onClick={() => {
                setReceipt('')
                setPaymentScope({ shop: row.shop, company: row.company, customerId: row.customerId })
              }}>Record cash</button>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
    <section className="shops" aria-labelledby="shops-heading">
      <h2 id="shops-heading">Shops</h2>
      <label>Find a shop
        <input value={shopSearch} onChange={(event) => setShopSearch(event.target.value)} placeholder="Name, town or route" />
      </label>
      {visibleShops.length ? <ul>{visibleShops.map((shop) => <li key={shop.id}>
        <strong>{shop.shop}</strong> · {shop.town}{shop.route && ` · ${shop.route}`}
      </li>)}</ul> : <p>No shops found.</p>}
    </section>
  </>
}

function DemoDashboard() {
  const [allocations, setAllocations] = useState(demoAllocations)
  const [customers, setCustomers] = useState(() =>
    ['Lake Road Stores', 'Central Grocers', 'Market Corner'].map((shop, index) => ({
      id: index + 1, shop, town: 'Kandy', ownerName: '', phone: '', route: 'Town',
      creditLimit: 2_500_000, creditPeriod: 30,
      companyIds: companies.flatMap((name, companyIndex) =>
        demoBills.some((bill) => bill.shop === shop && bill.company === name) ? [companyIndex + 1] : []),
    })))
  const [bills, setBills] = useState(() => demoBills.map((bill) => ({
    ...bill, customerId: customers.find((customer) => customer.shop === bill.shop)?.id ?? 0,
  })))
  const [count, setCount] = useState(0)
  const catalog = { companies: companies.map((name, index) => ({ id: index + 1, name })), customers, isOwner: true }

  async function recordPayment(payment: CashPayment) {
    const { rows } = summarize(bills, allocations, demoDate, payment.company)
    const preview = previewCashPayment(rows.filter((row) => row.shop === payment.shop), payment.billReferences, payment.amount)
    if (preview.remaining) throw new Error('Payment exceeds the selected balances.')
    setAllocations([...allocations, ...preview.allocations.map((allocation) => ({ ...allocation, state: 'cash' as const }))])
    setCount(count + 1)
    return `DEMO-${count + 1}`
  }

  async function saveShop(input: CustomerInput) {
    const shop = input.shop.trim()
    const town = input.town.trim()
    if (!shop || !town) throw new Error('Enter the shop name and town.')
    if (customers.some((item) => item.shop.toLowerCase() === shop.toLowerCase() && item.town.toLowerCase() === town.toLowerCase())) {
      throw new Error('A shop with this name and town already exists.')
    }
    setCustomers([...customers, { ...input, shop, town, id: customers.length + 1 }])
  }

  async function saveBill(input: BillInput) {
    const customer = customers.find((item) => item.id === input.customerId)
    const supplier = catalog.companies.find((item) => item.id === input.companyId)
    if (!customer || !supplier || !customer.companyIds.includes(supplier.id) || !input.billNo.trim()) {
      throw new Error('Check the shop, company and printed bill number.')
    }
    const existing = bills.find((bill) => bill.company === supplier.name && (bill.billNo ?? bill.reference) === input.billNo)
    if (existing) throw new Error(`Printed bill number already exists (${existing.reference}). Check the printed bill.`)
    const reference = `BL-${String(bills.length - demoBills.length + 1).padStart(6, '0')}`
    setBills([...bills, { ...input, reference, shop: customer.shop, company: supplier.name, dueDate: dueDate(input.billDate, input.creditPeriod) }])
    return reference
  }

  return <Dashboard bills={bills} allocations={allocations} today={demoDate} recordPayment={recordPayment}
    catalog={catalog} saveShop={saveShop} saveBill={saveBill} />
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
  const [snapshot, setSnapshot] = useState<Snapshot & { catalog: Catalog }>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    Promise.all([loadDashboard(), loadCatalog()]).then(
      ([data, catalog]) => { if (current) setSnapshot({ ...data, catalog }) },
      () => { if (current) setFailed(true) },
    )
    return () => { current = false }
  }, [attempt])

  if (failed) return <><p role="alert">Could not load the ledger. Check your staff access or try again.</p>
    <button onClick={() => { setFailed(false); setAttempt(attempt + 1) }}>Retry</button></>
  if (!snapshot) return <p role="status">Loading ledger…</p>
  const refresh = () => setAttempt((value) => value + 1)
  return <Dashboard {...snapshot} today={sriLankaDate(new Date())}
    saveShop={async (input) => { await addCustomer(input); refresh() }}
    saveBill={async (input) => { const reference = await addBill(input); refresh(); return reference }}
    recordPayment={async (payment) => {
    const receipt = await saveCashPayment(payment)
    refresh()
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
