import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Blacklisted, Modal, parseRupees, Req } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatDate, formatMoney } from '../format'
import { en } from '../i18n/en'
import { addDays, dealsWith, limitUsed, sumBalance } from '../model'
import { useCompany } from '../shell/company'
import { useStore } from '../store'

const t = en.newBill

/** Prototype openNewBill(), with the SRS printed bill number (FR-12) and either-order shop and company (FR-10). */
export function NewBillForm({ customer: initialCustomer, onClose }: { customer?: string; onClose: () => void }) {
  const store = useStore()
  const { company: scope } = useCompany()
  const navigate = useNavigate()
  const toast = useToast()
  const { customers, bills } = store.ledger
  const inScope = customers.filter((item) => item.id === initialCustomer || dealsWith(item, scope))

  const firstCustomer = initialCustomer ?? (inScope[0] ?? customers[0])?.id ?? ''
  const firstCompanies = customers.find((item) => item.id === firstCustomer)?.companies ?? []
  const [customerId, setCustomerId] = useState(firstCustomer)
  const [company, setCompany] = useState(firstCompanies.includes(scope) ? scope : firstCompanies[0] ?? '')
  // FR-10: whichever the user picks first limits the other list.
  const [lead, setLead] = useState<'customer' | 'company' | null>(null)
  const [no, setNo] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(store.today)
  const [days, setDays] = useState(String(customers.find((item) => item.id === firstCustomer)?.days ?? 30))
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const customer = customers.find((item) => item.id === customerId)
  const allCompanies = scope ? [scope] : store.companies
  const customerOptions = lead === 'company' && company ? inScope.filter((item) => item.companies.includes(company)) : inScope
  const companyOptions = customer && lead !== 'company' ? customer.companies : allCompanies

  const cents = parseRupees(amount)
  const period = Math.max(0, parseInt(days) || 0)
  const due = addDays(date || store.today, period)

  function chooseCustomer(id: string) {
    setCustomerId(id)
    setLead(id ? 'customer' : company ? 'company' : null)
    const next = customers.find((item) => item.id === id)
    if (next) {
      setDays(String(next.days))
      if (!next.companies.includes(company)) setCompany(next.companies[0] ?? '')
    }
  }
  function chooseCompany(name: string) {
    setCompany(name)
    if (!customer) setLead(name ? 'company' : null)
  }

  async function save() {
    const printed = no.trim()
    if (!customer || !company) return setMessage(t.noShop)
    if (!printed) return setMessage(t.noNumber)
    const existing = bills.find((bill) => bill.company === company && bill.no.toLowerCase() === printed.toLowerCase())
    if (existing) return setMessage(t.duplicate(printed, company, existing.ref))
    if (cents <= 0) return setMessage(t.noAmount)
    if ((date || store.today) > store.today) return setMessage(t.futureDate)
    setBusy(true)
    try {
      const ref = await store.addBill({ customer: customer.id, company, no: printed, amount: cents, date: date || store.today, days: period })
      onClose()
      navigate(`/bills/${encodeURIComponent(ref)}`)
      toast(t.saved(printed, customer.name, formatMoney(cents), formatDate(due)))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }

  return <Modal title={t.title} titleId="nbTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy} focus="nbAmt">
    <div className="frow">
      <div className="field"><label htmlFor="nbCust">{en.forms.customer} <Req /></label>
        <select id="nbCust" aria-required="true" value={customerId} onChange={(event) => chooseCustomer(event.target.value)}>
          <option value="">{en.forms.chooseShop}</option>
          {customerOptions.map((item) => <option key={item.id} value={item.id}>{item.name}, {item.town}</option>)}
        </select>
        {customer?.blacklist && <span><Blacklisted customer={customer} reason /></span>}
      </div>
      <div className="field"><label htmlFor="nbCo">{en.forms.company} <Req /></label>
        <select id="nbCo" aria-required="true" value={company} onChange={(event) => chooseCompany(event.target.value)}>
          {!customer && <option value="">{en.forms.anyCompany}</option>}
          {companyOptions.map((name) => <option key={name}>{name}</option>)}
        </select></div>
    </div>
    <div className="frow">
      <div className="field"><label htmlFor="nbNo">{t.printedNo} <Req /></label>
        <input id="nbNo" aria-required="true" value={no} autoComplete="off" onChange={(event) => setNo(event.target.value)} />
        <span className="tag">{t.printedHelp} {t.systemRef(store.nextRef)}</span></div>
      <div className="field"><label htmlFor="nbAmt">{t.amount} <Req /></label>
        <input id="nbAmt" aria-required="true" type="number" min="0" step="0.01" inputMode="decimal" placeholder={t.amountPlaceholder} value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
    </div>
    <div className="frow">
      <div className="field"><label htmlFor="nbDate">{t.date} <Req /></label>
        <input id="nbDate" aria-required="true" type="date" max={store.today} value={date} onChange={(event) => setDate(event.target.value)} /></div>
      <div className="field"><label htmlFor="nbDays">{t.days} <Req /></label>
        <input id="nbDays" aria-required="true" type="number" min="0" step="1" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} /></div>
    </div>
    <div className="alloc"><div className="alloc-h"><span>{t.due}</span><span>{formatDate(due)}</span></div>
      <div className="none">{customer && <CreditNote customerId={customer.id} amount={cents} />}</div></div>
  </Modal>
}

/** "{Shop} owes Rs X now, Rs Y with this bill. That is N% of the Rs L credit limit." A warning only. */
function CreditNote({ customerId, amount }: { customerId: string; amount: number }) {
  const { ledger } = useStore()
  const customer = ledger.customers.find((item) => item.id === customerId)!
  const shopBills = ledger.bills.filter((bill) => bill.customer === customerId)
  const owed = sumBalance(shopBills)
  const after = owed + amount
  const used = limitUsed(after, customer.limit)
  const overdue = shopBills.filter((bill) => bill.status === 'Overdue').length
  const colour = used >= 100 ? 'var(--bad)' : used >= 80 ? 'var(--warn)' : 'inherit'
  return <>
    {t.owes(customer.name, formatMoney(owed))}{amount ? t.withBill(formatMoney(after)) : ''}
    {customer.limit ? <>{t.usedPrefix}<b style={{ color: colour }}>{used}%</b>{t.usedSuffix(formatMoney(customer.limit))}</> : t.noLimit}
    {overdue > 0 && <> <span className="tag bad">{t.alreadyOverdue(overdue)}</span></>}
    {customer.limit > 0 && used >= 100 && <> <span className="tag bad">{t.overLimit}</span></>}
  </>
}
