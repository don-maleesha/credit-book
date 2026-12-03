import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import type { Session } from '@supabase/supabase-js'
import { previewCashPayment, type CashPayment } from './cash'
import { dueDate, type BillInput, type Catalog, type CustomerInput } from './catalog'
import { ComingSoon, Panel } from './components/ui'
import { useToast } from './components/Toast'
import { demoAllocations, demoBills, demoDate } from './demo'
import { en } from './i18n/en'
import { companies, sriLankaDate, summarize } from './ledger'
import { Dashboard, type DashboardProps } from './pages/Dashboard'
import { AppShell } from './shell/AppShell'
import { CompanyProvider } from './shell/company'
import { addBill, addCustomer, client, incompleteConfig, loadCatalog, loadDashboard, saveCashPayment, type Snapshot } from './supabase'

// Development-only design check page; the production build leaves it out.
const ComponentGallery = import.meta.env.DEV ? lazy(() => import('./pages/ComponentGallery')) : () => null

/** The signed-in (or demo) app: shell, menu and pages. */
function Workspace({ demo, onSignOut, userName, distributor, ...data }: DashboardProps & {
  demo?: boolean
  onSignOut?: () => void
  userName: string
  distributor?: string
}) {
  const companyNames = useMemo(() => data.catalog.companies.map((item) => item.name), [data.catalog.companies])
  const user = { name: userName, isOwner: data.catalog.isOwner }
  return <CompanyProvider companies={companyNames}>
    <Routes>
      <Route element={<AppShell today={data.today} user={user} distributor={distributor} demo={demo} onSignOut={onSignOut} />}>
        <Route index element={<Dashboard {...data} />} />
        <Route path="bills" element={<ComingSoon title={en.nav.bills} />} />
        <Route path="cheques" element={<ComingSoon title={en.nav.cheques} />} />
        <Route path="customers" element={<ComingSoon title={en.nav.customers} />} />
        <Route path="ageing" element={<ComingSoon title={en.nav.ageing} />} />
        <Route path="settings" element={data.catalog.isOwner ? <ComingSoon title={en.nav.settings} /> : <Navigate to="/" replace />} />
        {import.meta.env.DEV && <Route path="dev/components" element={<Suspense><ComponentGallery /></Suspense>} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  </CompanyProvider>
}

function DemoApp() {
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
  const catalogCompanies = useMemo(() => companies.map((name, index) => ({ id: index + 1, name })), [])
  const catalog: Catalog = { companies: catalogCompanies, customers, isOwner: true }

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

  return <Workspace demo userName={en.app.demoBadge} distributor={en.app.demoDistributor}
    bills={bills} allocations={allocations} today={demoDate} catalog={catalog}
    recordPayment={recordPayment} saveShop={saveShop} saveBill={saveBill} />
}

// The staff member's name and the distributor's name come from Settings in step 3; until then the sign-in email is shown.
function StaffApp({ userName, onSignOut }: { userName: string; onSignOut: () => void }) {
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

  if (failed) return <CenteredMessage>
    <p role="alert">{en.app.loadFailed}</p>
    <button className="btn primary" onClick={() => { setFailed(false); setAttempt(attempt + 1) }}>{en.app.retry}</button>
  </CenteredMessage>
  if (!snapshot) return <CenteredMessage><p role="status">{en.app.loading}</p></CenteredMessage>

  const refresh = () => setAttempt((value) => value + 1)
  return <Workspace {...snapshot} today={sriLankaDate(new Date())} userName={userName} onSignOut={onSignOut}
    saveShop={async (input) => { await addCustomer(input); refresh() }}
    saveBill={async (input) => { const reference = await addBill(input); refresh(); return reference }}
    recordPayment={async (payment) => {
      const receipt = await saveCashPayment(payment)
      refresh()
      return receipt
    }} />
}

function CenteredMessage({ children }: { children: ReactNode }) {
  return <main className="sign-in-page"><Panel className="sign-in">{children}</Panel></main>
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
      if (error) setMessage(en.signIn.failed)
    } catch {
      setMessage(en.signIn.offline)
    } finally {
      setPending(false)
    }
  }

  return <main className="sign-in-page">
    <section className="panel sign-in" aria-labelledby="sign-in-heading">
      <div className="brand"><span className="brand-mark" aria-hidden="true">{en.app.mark}</span><b>{en.app.name}</b></div>
      <h1 id="sign-in-heading">{en.signIn.title}</h1>
      <form onSubmit={signIn}>
        <div className="field"><label htmlFor="sign-in-email">{en.signIn.email}</label>
          <input id="sign-in-email" required name="email" type="email" autoComplete="username" /></div>
        <div className="field"><label htmlFor="sign-in-password">{en.signIn.password}</label>
          <input id="sign-in-password" required name="password" type="password" autoComplete="current-password" /></div>
        <button className="btn primary" disabled={pending}>{pending ? en.signIn.pending : en.signIn.submit}</button>
        {message && <p className="error" role="alert">{message}</p>}
      </form>
    </section>
  </main>
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>()
  const toast = useToast()

  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession))
    return () => data.subscription.unsubscribe()
  }, [])

  async function signOut() {
    try {
      const result = await client?.auth.signOut({ scope: 'local' })
      if (result?.error) toast(en.topbar.signOutFailed, 'bad')
    } catch {
      toast(en.topbar.signOutFailed, 'bad')
    }
  }

  if (incompleteConfig) return <CenteredMessage><p role="alert">{en.app.configMissing}</p></CenteredMessage>
  if (!client) return <DemoApp />
  if (session === undefined) return <CenteredMessage><p role="status">{en.app.checkingSession}</p></CenteredMessage>
  return session ? <StaffApp key={session.user.id} userName={session.user.email ?? ''} onSignOut={signOut} /> : <SignIn />
}
