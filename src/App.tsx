import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Route, Routes } from 'react-router'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import type { Catalog } from './domain/catalog'
import { PasswordInput } from './components/PasswordInput'
import { useToast } from './components/Toast'
import { en } from './i18n/en'
import { sriLankaDate } from './domain/ledger'
import { loginEmail, signInName } from './domain/signIn'
import { Ageing } from './pages/Ageing'
import { AuditLog } from './pages/AuditLog'
import { BankRun } from './pages/BankRun'
import { OpeningBalances } from './pages/OpeningBalances'
import { Collections } from './pages/Collections'
import { BillPage } from './pages/BillPage'
import { Bills } from './pages/Bills'
import { Cheques } from './pages/Cheques'
import { CustomerPage } from './pages/CustomerPage'
import { Customers } from './pages/Customers'
import { Dashboard } from './pages/Dashboard'
import { NotFound } from './pages/NotFound'
import { Settings } from './pages/Settings'
import { Users } from './pages/Users'
import { AppShell } from './shell/AppShell'
import { CompanyProvider } from './shell/company'
import { WorkspaceProvider } from './shell/workspace'
import { ThemeSwitcher } from './shell/ThemeSwitcher'
import { StoreProvider, useDemoStore, type Store } from './store'
import { isIdle, markActive, watchIdle } from './store/idle'
import { usePulse } from './store/pulse'
import {
  addBank, addBill, addCompany, addCreditNote, cancelBill, cancelCreditNote, restoreBill, correctBill, addCustomer, applyShopCredit, client, customersFromCatalog, incompleteConfig, loadBanks, loadCatalog, loadCompanies,
  recordPayment, reversePayment, rpc, serverQueries, setBankActive, setBlacklist, setChequeStatus, setCompanyActive, setCompanyOrder,
  importOpening, undoChequeStatus, updateBank, updateCompany, updateCustomer, addUser, changePassword, loadUsers, resetPassword, setUserActive, updateUser,
} from './api'

// Development only: sign in automatically with the account in .env.local (VITE_DEV_EMAIL and VITE_DEV_PASSWORD),
// so the app opens straight to the dashboard.
// Production builds drop this (import.meta.env.DEV is false) and always show the sign-in screen.
const devAccount = import.meta.env.DEV && import.meta.env.VITE_DEV_EMAIL && import.meta.env.VITE_DEV_PASSWORD
  ? { email: loginEmail(String(import.meta.env.VITE_DEV_EMAIL)), password: String(import.meta.env.VITE_DEV_PASSWORD) }
  : null

/** The signed-in (or demo) app: shell, menu and pages. */
function Workspace({ store, onSignOut }: { store: Store; onSignOut?: () => void }) {
  return <StoreProvider store={store}>
    <CompanyProvider companies={store.companies}>
      <WorkspaceProvider>
        <Routes>
          <Route element={<AppShell onSignOut={onSignOut} />}>
            <Route index element={<Dashboard />} />
            <Route path="bills" element={<Bills />} />
            <Route path="bills/:ref" element={<BillPage />} />
            <Route path="cheques" element={<Cheques />} />
            <Route path="customers" element={<Customers />} />
            <Route path="customers/:id" element={<CustomerPage />} />
            <Route path="ageing" element={<Ageing />} />
            <Route path="collections" element={<Collections />} />
            <Route path="bank-run" element={<BankRun />} />
            <Route path="settings" element={<Settings />} />
            <Route path="settings/users" element={<Users />} />
            <Route path="settings/opening" element={<OpeningBalances />} />
            <Route path="settings/audit" element={<AuditLog />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </WorkspaceProvider>
    </CompanyProvider>
  </StoreProvider>
}

function DemoApp() {
  // Re-rendered on each pulse beat, so "today" moves on at midnight.
  usePulse()
  return <Workspace store={useDemoStore()} />
}

// signedInAs is the username or email; the person's name, once they have one, comes with the catalog.
function StaffApp({ signedInAs, onSignOut }: { signedInAs: string; onSignOut: () => void }) {
  // NFR-1: only the catalog (companies, shops, banks) loads up front; each screen asks for its own bills and payments.
  const [catalog, setCatalog] = useState<Catalog>()
  // Bumped after every save, so each screen asks again.
  const [version, setVersion] = useState(0)
  // 'access' when the database says this account is not staff, so the screen can offer Sign out.
  const [failed, setFailed] = useState<false | 'load' | 'access'>(false)
  const [attempt, setAttempt] = useState(0)
  // Re-rendered on each pulse beat, so "today" moves on at midnight (and every screen asks again).
  usePulse()

  useEffect(() => {
    let current = true
    loadCatalog().then(
      (data) => { if (current) setCatalog(data) },
      (error: { code?: string }) => { if (current) setFailed(error?.code === '42501' ? 'access' : 'load') },
    )
    return () => { current = false }
  }, [attempt])

  // After a save, wait for fresh data so the next screen (for example the new shop's page) can find it.
  const refresh = useCallback(async () => {
    const data = await loadCatalog()
    setCatalog(data)
    setVersion((count) => count + 1)
  }, [])
  const today = sriLankaDate(new Date())
  const store = useMemo<Store | null>(() => {
    if (!catalog) return null
    const customers = customersFromCatalog(catalog)
    const companyId = (name: string) => catalog.companies.find((company) => company.name === name)?.id ?? 0
    const bankId = (name: string) => catalog.banks?.find((bank) => bank.name === name)?.id ?? 0
    const chequeState = { Deposited: 'deposited', Cleared: 'cleared', Bounced: 'bounced' } as const
    return {
      demo: false, today, distributor: '', user: { name: catalog.userName || signedInAs, isOwner: catalog.isOwner },
      companies: catalog.companies.map((company) => company.name),
      banks: (catalog.banks ?? []).map((bank) => bank.name), chequeLength: catalog.chequeNumberLength ?? 6, routes: [...new Set(catalog.customers.map((customer) => customer.route).filter(Boolean))],
      customers, queries: serverQueries(rpc, customers, today), cache: new Map(),
      can: { cheques: true, cancelBill: true }, nextRef: catalog.nextBillReference ?? '',
      async addBill(input) {
        const reference = await addBill({ customerId: Number(input.customer), companyId: companyId(input.company), billNo: input.no, billDate: input.date, amount: input.amount, creditPeriod: input.days })
        await refresh()
        return reference
      },
      async addCustomer(input) {
        const id = await addCustomer({ shop: input.name, town: input.town, ownerName: input.owner === '—' ? '' : input.owner, phone: input.phone === '—' ? '' : input.phone,
          route: input.route, creditLimit: input.limit, creditPeriod: input.days, companyIds: input.companies.map(companyId) })
        await refresh()
        return String(id)
      },
      async updateCustomer(id, input) {
        await updateCustomer(Number(id), { shop: input.name, town: input.town, ownerName: input.owner === '—' ? '' : input.owner, phone: input.phone === '—' ? '' : input.phone,
          route: input.route, creditLimit: input.limit, creditPeriod: input.days, companyIds: input.companies.map(companyId) })
        await refresh()
      },
      async setBlacklist(id, input) {
        await setBlacklist(Number(id), input && { reason: input.reason, companyIds: input.companies.map(companyId) })
        await refresh()
      },
      async recordPayment(input) {
        const cheque = input.cheque
        await recordPayment({
          requestKey: input.requestKey, customerId: Number(input.customer), companyId: companyId(input.company),
          billReferences: input.alloc.map((item) => item.bill), amount: input.amount, receivedOn: input.date,
          cheque: cheque && { no: cheque.no, bankId: bankId(cheque.bank), branch: cheque.branch ?? '', date: cheque.date, redepositOf: cheque.redepositOf },
        })
        await refresh()
      },
      async applyCredit(customer, company) {
        const applied = await applyShopCredit(Number(customer), companyId(company))
        await refresh()
        return applied
      },
      async reversePayment(id, reason) { await reversePayment(id, reason); await refresh() },
      async setCheque(id, to, reason) {
        if (to === 'Received') throw new Error(en.cheques.notAllowed('Received', to))
        await setChequeStatus(id, chequeState[to], reason)
        await refresh()
      },
      async undoCheque(id, reason) { await undoChequeStatus(id, reason); await refresh() },
      async cancelBill(ref, reason) { await cancelBill(ref, reason); await refresh() },
      async restoreBill(ref, reason) { await restoreBill(ref, reason); await refresh() },
      async correctBill(ref, fields, reason) {
        await correctBill(ref, { billNo: fields.no, billDate: fields.date, amount: fields.amount, creditPeriod: fields.days }, reason)
        await refresh()
      },
      async addCreditNote(bill, amount, reason, date) {
        const reference = await addCreditNote(bill, amount, reason, date)
        await refresh()
        return reference
      },
      async cancelCreditNote(id, reason) { await cancelCreditNote(id, reason); await refresh() },
      companyAdmin: {
        async list() {
          return (await loadCompanies()).map((company) => ({ id: String(company.id), name: company.name, prefix: company.billPrefix,
            active: company.active, shops: company.shops, openBills: company.openBills }))
        },
        async add(name, prefix) { await addCompany(name, prefix); await refresh() },
        async update(id, name, prefix) { await updateCompany(Number(id), name, prefix); await refresh() },
        async reorder(ids) { await setCompanyOrder(ids.map(Number)); await refresh() },
        async setActive(id, active) { await setCompanyActive(Number(id), active); await refresh() },
      },
      async importOpening(fileName, plan) {
        const result = await importOpening(fileName, plan)
        await refresh()
        return result
      },
      changePassword,
      userAdmin: {
        list: loadUsers,
        async add(user) { await addUser(user); await refresh() },
        async update(id, name, role) { await updateUser(id, name, role); await refresh() },
        async setActive(id, active) { await setUserActive(id, active); await refresh() },
        async resetPassword(id, password) { await resetPassword(id, password); await refresh() },
      },
      bankAdmin: {
        async list() { return (await loadBanks()).map((bank) => ({ ...bank, id: String(bank.id) })) },
        async add(name) { await addBank(name); await refresh() },
        async update(id, name) { await updateBank(Number(id), name); await refresh() },
        async setActive(id, active) { await setBankActive(Number(id), active); await refresh() },
      },
    }
    // version is not read here: a new store after each save is what makes the screens ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, version, today, signedInAs, refresh])

  if (failed === 'access') return <CenteredMessage>
    <p role="alert">{en.app.notStaff(signedInAs)}</p>
    <button className="btn primary" onClick={onSignOut}>{en.topbar.signOut}</button>
  </CenteredMessage>
  if (failed) return <CenteredMessage>
    <p role="alert">{en.app.loadFailed}</p>
    <button className="btn primary" onClick={() => { setFailed(false); setAttempt(attempt + 1) }}>{en.app.retry}</button>
  </CenteredMessage>
  if (!store) return <CenteredMessage><p role="status">{en.app.loading}</p></CenteredMessage>
  return <Workspace store={store} onSignOut={onSignOut} />
}

function CenteredMessage({ children }: { children: ReactNode }) {
  return <main className="sign-in-page"><section className="panel sign-in">{children}</section></main>
}

function SignIn({ notice = '' }: { notice?: string }) {
  const [message, setMessage] = useState(notice)
  const [pending, setPending] = useState(false)

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || pending) return
    const form = new FormData(event.currentTarget)
    setPending(true)
    setMessage('')
    // Yesterday's last click must not end today's session as soon as it starts.
    markActive()
    try {
      const { error } = await client.auth.signInWithPassword({
        email: loginEmail(String(form.get('username'))), password: String(form.get('password')),
      })
      if (error) setMessage(isAuthRetryableFetchError(error) ? en.signIn.offline : error.status === 429 ? en.signIn.tooMany : en.signIn.failed)
    } catch {
      setMessage(en.signIn.offline)
    } finally {
      setPending(false)
    }
  }

  return <main className="sign-in-page">
    <section className="panel sign-in" aria-labelledby="sign-in-heading">
      <div className="brand"><div className="brand-mark" aria-hidden="true" /><div><b>{en.app.name}</b></div></div>
      <h1 id="sign-in-heading">{en.signIn.title}</h1>
      <form onSubmit={signIn}>
        <div className="field"><label htmlFor="sign-in-username">{en.signIn.username}</label>
          <input id="sign-in-username" required name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
        <div className="field"><label htmlFor="sign-in-password">{en.signIn.password}</label>
          <PasswordInput id="sign-in-password" required name="password" autoComplete="current-password" /></div>
        <button className="btn primary" disabled={pending}>{pending ? en.signIn.pending : en.signIn.submit}</button>
        {message && <p className="error" role="alert">{message}</p>}
      </form>
      <ThemeSwitcher />
    </section>
  </main>
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>()
  // 'off' once tried (or not configured), so signing out shows the sign-in screen instead of signing in again.
  const [autoSignIn, setAutoSignIn] = useState<'waiting' | 'failed' | 'off'>(devAccount ? 'waiting' : 'off')
  // Signed out by the 8-hour limit, so the sign-in screen says why.
  const [timedOut, setTimedOut] = useState(false)
  const toast = useToast()

  // FR-27. The screen goes first; Supabase then forgets the session on this device, even offline.
  const endIdleSession = useCallback(() => {
    setTimedOut(true)
    setSession(null)
    void client?.auth.signOut({ scope: 'local' }).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((event, nextSession) => {
      // A session found when the browser opens again may be too old. Supabase asks not to call it
      // from inside this callback, so signing out waits for the next moment.
      if (nextSession && isIdle()) {
        setTimedOut(true)
        setSession(null)
        setTimeout(endIdleSession)
        return
      }
      if (nextSession) setTimedOut(false)
      else if (event === 'SIGNED_OUT' && isIdle()) setTimedOut(true)
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [endIdleSession])

  const signedIn = Boolean(session)
  useEffect(() => (signedIn ? watchIdle(endIdleSession) : undefined), [signedIn, endIdleSession])

  useEffect(() => {
    if (!client || !devAccount || session === undefined || autoSignIn !== 'waiting') return
    if (session) return setAutoSignIn('off')
    markActive()
    client.auth.signInWithPassword(devAccount).then(
      ({ error }) => setAutoSignIn(error ? 'failed' : 'off'),
      () => setAutoSignIn('failed'),
    )
  }, [session, autoSignIn])

  async function signOut() {
    try {
      const result = await client?.auth.signOut({ scope: 'local' })
      if (result?.error) toast(en.topbar.signOutFailed)
    } catch {
      toast(en.topbar.signOutFailed)
    }
  }

  if (incompleteConfig) return <CenteredMessage><p role="alert">{en.app.configMissing}</p></CenteredMessage>
  if (!client) return <DemoApp />
  if (session === undefined) return <CenteredMessage><p role="status">{en.app.checkingSession}</p></CenteredMessage>
  if (session) return <StaffApp key={session.user.id} signedInAs={signInName(session.user.email ?? '')} onSignOut={signOut} />
  if (autoSignIn === 'waiting') return <CenteredMessage><p role="status">{en.app.devSigningIn}</p></CenteredMessage>
  return <SignIn notice={timedOut ? en.signIn.timedOut : autoSignIn === 'failed' ? en.app.devSignInFailed : ''} />
}
