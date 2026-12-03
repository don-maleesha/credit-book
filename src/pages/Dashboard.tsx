import { useEffect, useState } from 'react'
import { CashPaymentForm } from '../CashPaymentForm'
import type { CashPayment } from '../cash'
import type { BillInput, Catalog, CustomerInput } from '../catalog'
import { EntryForm } from '../EntryForm'
import { formatDate, formatMoney } from '../format'
import { summarize, type Company } from '../ledger'
import { useCompany } from '../shell/company'
import type { Snapshot } from '../supabase'

export type DashboardProps = Snapshot & {
  today: string
  catalog: Catalog
  recordPayment: (payment: CashPayment) => Promise<string>
  saveShop: (input: CustomerInput) => Promise<void>
  saveBill: (input: BillInput) => Promise<string>
}

export function Dashboard({ bills, allocations, today, recordPayment, catalog, saveShop, saveBill }: DashboardProps) {
  const { company, setLocked } = useCompany()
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

  // The open form works on one company's bills, so the switcher waits until it closes.
  useEffect(() => {
    setLocked(busy)
    return () => setLocked(false)
  }, [busy, setLocked])

  return <div className="page legacy">
    <div className="page-head"><h1>Collections</h1></div>
    <div className="actions">
      <button className="btn" disabled={busy} onClick={() => { setNotice(''); setEntry('shop') }}>Add shop</button>
      <button className="btn" disabled={busy || !catalog.customers.length} onClick={() => { setNotice(''); setEntry('bill') }}>New bill</button>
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
    <section className="panel" aria-labelledby="bills-heading">
      <h2 id="bills-heading">Bills</h2>
      {rows.length === 0 ? <p>No bills to display.</p> :
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Bills">
          <table>
            <thead><tr><th>Bill</th><th>Shop</th><th>Company</th><th>Due date</th><th>Status</th><th className="r">Balance</th><th className="r">Payment</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.reference}>
              <th scope="row">{row.reference}{row.billNo && <><br /><small>Printed {row.billNo}</small></>}</th>
              <td>{row.shop}{row.customerId && <><br /><small>{catalog.customers.find((item) => item.id === row.customerId)?.town}</small></>}</td><td>{row.company}</td>
              <td>{formatDate(row.dueDate)}</td><td>{row.status}</td><td className="r">{formatMoney(row.balance)}</td>
              <td className="r">{row.balance > 0 && <button className="btn" disabled={busy} onClick={() => {
                setReceipt('')
                setPaymentScope({ shop: row.shop, company: row.company, customerId: row.customerId })
              }}>Record cash</button>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
    <section className="panel shops" aria-labelledby="shops-heading">
      <h2 id="shops-heading">Shops</h2>
      <label>Find a shop
        <input value={shopSearch} onChange={(event) => setShopSearch(event.target.value)} placeholder="Name, town or route" />
      </label>
      {visibleShops.length ? <ul>{visibleShops.map((shop) => <li key={shop.id}>
        <strong>{shop.shop}</strong> · {shop.town}{shop.route && ` · ${shop.route}`}
      </li>)}</ul> : <p>No shops found.</p>}
    </section>
  </div>
}
