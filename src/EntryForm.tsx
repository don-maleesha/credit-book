import { useState, type FormEvent } from 'react'
import { parseAmount } from './cash'
import { creditWarnings, dueDate, type BillInput, type Catalog, type CustomerInput } from './catalog'
import type { Bill } from './ledger'

type Props = {
  catalog: Catalog
  mode: 'shop' | 'bill'
  company: string
  today: string
  rows: (Bill & { balance: number; status: string })[]
  formatMoney: (amount: number) => string
  saveShop: (input: CustomerInput) => Promise<void>
  saveBill: (input: BillInput) => Promise<string>
  onSaved: (message: string) => void
  onClose: () => void
}

export function EntryForm({ catalog, mode, company, today, rows, formatMoney, saveShop, saveBill, onSaved, onClose }: Props) {
  const [companyId, setCompanyId] = useState(catalog.companies.find((item) => item.name === company)?.id ?? 0)
  const [customerId, setCustomerId] = useState(0)
  const [shopSearch, setShopSearch] = useState('')
  const [billDate, setBillDate] = useState(today)
  const [period, setPeriod] = useState('30')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const customer = catalog.customers.find((item) => item.id === customerId)
  const selectedShops = catalog.customers.filter((item) =>
    (!companyId || item.companyIds.includes(companyId)) && (
      item.id === customerId || [item.shop, item.town, item.route].some((field) => field.toLowerCase().includes(shopSearch.trim().toLowerCase()))
    ))
  const amountMinor = parseAmount(amount)
  const warnings = customer ? creditWarnings(rows, customer, amountMinor ?? 0) : null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const value = (field: string) => String(form.get(field) ?? '')
    setBusy(true)
    setMessage('')
    try {
      if (mode === 'shop') {
        const companyIds = form.getAll('companyIds').map(Number)
        if (!companyIds.length) throw new Error('Select at least one company.')
        const rawLimit = value('creditLimit').trim()
        const creditLimit = /^0+(?:\.0{1,2})?$/.test(rawLimit) || rawLimit === '' ? 0 : parseAmount(rawLimit)
        if (creditLimit === null) throw new Error('Enter a valid credit limit with up to two decimal places.')
        await saveShop({
          shop: value('shop'), town: value('town'), ownerName: value('ownerName'), phone: value('phone'),
          route: value('route'), creditLimit, creditPeriod: catalog.isOwner ? Number(value('creditPeriod')) : 30, companyIds,
        })
        onSaved('Shop added.')
      } else {
        if (!customerId || !companyId || !amountMinor) throw new Error('Choose a shop and company and enter a valid bill amount.')
        const reference = await saveBill({ customerId, companyId, billNo: value('billNo'), billDate, amount: amountMinor, creditPeriod: Number(period) })
        onSaved(`Bill ${reference} added.`)
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="cash-payment" aria-labelledby="entry-heading">
    <h2 id="entry-heading">{mode === 'shop' ? 'Add a shop' : 'New bill'}</h2>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>{mode === 'shop' ? 'Shop details' : 'Bill details'}</legend>
        {mode === 'shop' ? <>
          <label>Shop name<input name="shop" required /></label>
          <label>Town<input name="town" required /></label>
          <label>Owner name<input name="ownerName" /></label>
          <label>Phone<input name="phone" type="tel" /></label>
          <label>Route<input name="route" /></label>
          <fieldset><legend>Companies</legend>
            {catalog.companies.map((item) => <label className="bill-choice" key={item.id}>
              <input type="checkbox" name="companyIds" value={item.id} defaultChecked={item.id === companyId} />{item.name}
            </label>)}
          </fieldset>
          {catalog.isOwner && <>
            <label>Credit limit (LKR)<input name="creditLimit" inputMode="decimal" defaultValue="0" /></label>
            <label>Credit period (days)<input type="number" name="creditPeriod" min="0" max="3650" defaultValue="30" required /></label>
          </>}
        </> : <>
          <label>Company<select value={companyId || ''} required onChange={(event) => setCompanyId(Number(event.target.value))}>
            <option value="">Choose a company</option>
            {catalog.companies.filter((item) => !customer || customer.companyIds.includes(item.id))
              .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Find a shop<input value={shopSearch} onChange={(event) => setShopSearch(event.target.value)} placeholder="Name, town or route" /></label>
          <label>Shop<select value={customerId || ''} required onChange={(event) => {
            const id = Number(event.target.value)
            setCustomerId(id)
            setPeriod(String(catalog.customers.find((item) => item.id === id)?.creditPeriod ?? 30))
          }}>
            <option value="">Choose a shop</option>
            {selectedShops.map((item) => <option key={item.id} value={item.id}>{item.shop} · {item.town}</option>)}
          </select></label>
          <label>Printed bill number<input name="billNo" required /></label>
          <label>Bill date<input type="date" max={today} required value={billDate} onChange={(event) => setBillDate(event.target.value)} /></label>
          <label>Credit period (days)<input type="number" value={period} onChange={(event) => setPeriod(event.target.value)} min="0" max="3650" required /></label>
          {billDate && period && Number(period) >= 0 && Number(period) <= 3650 &&
            <p>Due date {dueDate(billDate, Number(period)).split('-').reverse().join('/')}</p>}
          <label>Amount (LKR)<input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" required /></label>
          {warnings && <div aria-live="polite">
            <p>Owed now {formatMoney(warnings.current)} · After this bill {formatMoney(warnings.projected)}</p>
            {warnings.used !== null && <p>Credit limit used {warnings.used.toFixed(1)}%</p>}
            {warnings.warning && <p>{warnings.warning}</p>}
            {warnings.overdue && <p>This shop has overdue bills.</p>}
          </div>}
        </>}
      </fieldset>
      {message && <p role="alert">{message}</p>}
      <div className="payment-actions">
        <button disabled={busy}>{busy ? 'Saving…' : mode === 'shop' ? 'Save shop' : 'Save bill'}</button>
        <button type="button" onClick={onClose} disabled={busy}>Close</button>
      </div>
    </form>
  </section>
}
