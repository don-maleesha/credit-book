import { useState } from 'react'
import { ShopPicker } from '../components/ShopPicker'
import { Blacklisted, Modal, parseRupees, Req, rupeesInput, Waiting } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatMoney, formatShortDate } from '../domain/format'
import { en } from '../i18n/en'
import { allocate, chequeWarnings, dealsWith, earlierCheque, normalizeChequeNumber, shopCredit } from '../domain/model'
import { scopeSummary } from '../domain/queries'
import { useCompany } from '../shell/company'
import { useStore, type NewPayment } from '../store'
import { useQuery } from '../store/query'

const t = en.payment

/** Prototype openPay()/drawPay(): one payment covers one company, applied oldest first (UX-6). */
export function PaymentForm({ bill: focusRef, customer: customerHint, onClose }: { bill?: string; customer?: string; onClose: () => void }) {
  const { company: scope } = useCompany()
  // Starts with the bill it was opened from, else the shop it was opened from, else the most overdue shop, else no shop.
  const focus = useQuery(focusRef ? 'bill:' + focusRef : null, (queries) => queries.bill(focusRef!))
  const summary = useQuery(focusRef || customerHint ? null : 'summary', (queries) => queries.summary())
  const focusBill = focus.data?.bills.find((bill) => bill.ref === focusRef)
  const waiting = focusRef ? focus.data === undefined && !focus.error : !customerHint && summary.data === undefined && !summary.error
  if (waiting) return <Modal title={t.title} titleId="payTitle" onClose={onClose} onSubmit={() => undefined} submitLabel={t.submit} busy>
    <p role="status" style={{ margin: 0 }}>{en.app.loading}</p>
  </Modal>
  const worst = summary.data && scopeSummary(summary.data, scope).followUp[0]
  const customer = focusBill?.customer ?? customerHint ?? worst?.customer ?? ''
  return <PaymentFields focus={focusBill && { ref: focusBill.ref, company: focusBill.company }} customer={customer} onClose={onClose} />
}

function PaymentFields({ focus, customer: startCustomer, onClose }: { focus?: { ref: string; company: string }; customer: string; onClose: () => void }) {
  const store = useStore()
  const { company: scope } = useCompany()
  const toast = useToast()
  const customers = store.customers
  const [requestKey] = useState(() => crypto.randomUUID())
  const [party, setParty] = useState<{ customer: string; company: string | null }>({ customer: startCustomer, company: focus?.company ?? null })
  const customerId = party.customer
  const customer = customers.find((item) => item.id === customerId)
  const own = customer?.companies ?? []

  // NFR-1: just this shop's bills and payments.
  const shop = useQuery(customerId ? 'customer:' + customerId : null, (queries) => queries.customer(customerId))
  const bills = shop.data?.bills ?? []
  const byDate = (a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
  // Until a company is chosen: the one in view, else the company of the shop's oldest open bill.
  const oldest = bills.filter((bill) => bill.customer === customerId && bill.balance > 0).sort(byDate)[0]
  const wanted = party.company ?? (scope || oldest?.company || '')
  // FR-10, as on the new bill form: with a shop picked, only its companies; without one, the company limits the shops.
  const company = customer ? (own.includes(wanted) ? wanted : own[0] ?? '') : wanted
  const companyOptions = customer ? own : scope ? [scope] : store.companies
  const openBills = bills.filter((bill) => bill.customer === customerId && bill.company === company && bill.balance > 0).sort(byDate)

  // Ticked bills and the amount start from the shop's open bills, or the one bill the form was opened from.
  const partyKey = customerId + '|' + company
  const focused = focus && focus.company === company ? openBills.find((bill) => bill.ref === focus.ref) : undefined
  const [tickedState, setTicked] = useState<{ key: string; refs: Set<string> }>()
  const [amountState, setAmount] = useState<{ key: string; value: string }>()
  const ticked = tickedState?.key === partyKey ? tickedState.refs : new Set(focused ? [focused.ref] : openBills.map((bill) => bill.ref))
  const amount = amountState?.key === partyKey ? amountState.value
    : shop.data ? rupeesInput(focused ? focused.balance : openBills.reduce((total, bill) => total + bill.balance, 0)) : ''

  const [method, setMethod] = useState<'Cash' | 'Cheque'>('Cash')
  const [date, setDate] = useState(store.today)
  const [chequeNo, setChequeNo] = useState('')
  const [bank, setBank] = useState(store.banks[0] ?? '')
  const [branch, setBranch] = useState('')
  const [chequeDate, setChequeDate] = useState(store.today)
  const [redeposit, setRedeposit] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone?: 'warn' }>({ text: '' })
  const [accepted, setAccepted] = useState('')
  const [busy, setBusy] = useState(false)

  const cents = parseRupees(amount)
  const { plan, left } = allocate(openBills, ticked, cents)
  const credit = shopCredit(shop.data?.payments ?? [], customerId, company)
  // BR-7: show the earlier payment with the same cheque; a returned one can be presented again.
  const typedNo = method === 'Cheque' ? normalizeChequeNumber(chequeNo, store.chequeLength) : null
  const lookup = useQuery(typedNo && bank ? `cheque:${typedNo}|${bank}` : null, (queries) => queries.chequeLookup(typedNo!, bank))
  const earlier = typedNo && bank ? earlierCheque(lookup.data ?? [], typedNo, bank) : undefined
  const canRedeposit = earlier?.cheque?.status === 'Bounced' && earlier.customer === customerId

  function changeParty(nextCustomer: string, nextCompany: string | null) {
    setParty({ customer: nextCustomer, company: nextCompany })
    setMessage({ text: '' })
  }
  function toggle(ref: string, on: boolean) {
    const next = new Set(ticked)
    if (on) next.add(ref)
    else next.delete(ref)
    setTicked({ key: partyKey, refs: next })
  }

  async function save() {
    if (!customer || !company) return setMessage({ text: t.noShop })
    if (!shop.data) return
    if (cents <= 0) return setMessage({ text: t.noAmount })
    if (!plan.length) return setMessage({ text: t.noTick })
    if ((date || store.today) > store.today) return setMessage({ text: t.futureDate })
    let cheque: NonNullable<NewPayment['cheque']> | undefined
    if (method === 'Cheque') {
      const no = normalizeChequeNumber(chequeNo, store.chequeLength)
      if (!no) return setMessage({ text: t.badCheque(store.chequeLength) })
      if (!bank) return setMessage({ text: store.banks.length ? t.noBank : t.noBanks })
      // Asked again when saving, so a cheque entered a moment ago elsewhere is not missed.
      let same
      try {
        same = await store.queries.chequeLookup(no, bank)
      } catch {
        return setMessage({ text: en.app.queryFailed })
      }
      const previous = earlierCheque(same, no, bank)
      const presentedAgain = previous?.cheque?.status === 'Bounced' && previous.customer === customerId
      const redepositOf = presentedAgain && redeposit ? previous!.id : undefined
      cheque = { no, bank, branch: branch.trim(), date: chequeDate || store.today, redepositOf }
      // Saying it is the returned cheque presented again answers the duplicate warning.
      const warnings = chequeWarnings(same, no, bank, cheque.date, store.today).filter((warning) => !(warning === 'duplicate' && redepositOf))
      const key = warnings.join() + no + bank + cheque.date
      if (warnings.length && accepted !== key) {
        setAccepted(key)
        const texts = warnings.map((warning) => warning === 'duplicate' && previous?.cheque ? `${t.warnings.duplicate} ${t.earlier(previous.id, en.cheques.tabs[previous.cheque.status])}` : t.warnings[warning])
        return setMessage({ text: `${texts.join(' ')} ${t.acceptWarning}`, tone: 'warn' })
      }
    }
    setBusy(true)
    try {
      await store.recordPayment({ requestKey, customer: customerId, company, method, amount: cents, date: date || store.today, alloc: plan, cheque })
      onClose()
      const numbers = plan.map((item) => bills.find((bill) => bill.ref === item.bill)?.no ?? item.bill)
      toast(t.saved(method, formatMoney(cents), numbers) + (left > 0 ? t.savedCredit(formatMoney(left)) : ''))
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : en.forms.failed })
      setBusy(false)
    }
  }

  const inScope = customers.filter((item) => item.id === customerId || dealsWith(item, scope))
  const customerOptions = company ? inScope.filter((item) => item.companies.includes(company)) : inScope
  return <Modal title={t.title} titleId="payTitle" onClose={onClose} onSubmit={save} message={message.text} messageTone={message.tone} submitLabel={t.submit} busy={busy} focus={startCustomer ? 'pAmt' : 'pCo'}>
    <div className="frow">
      <div className="field"><label htmlFor="pCo">{en.forms.company} <Req /></label>
        <select id="pCo" aria-required="true" value={company} onChange={(event) => changeParty(customerId, event.target.value)}>
          {!company && <option value="">{en.forms.anyCompany}</option>}
          {companyOptions.map((name) => <option key={name}>{name}</option>)}
        </select></div>
      <div className="field"><label htmlFor="pCust">{en.forms.customer} <Req /></label>
        <ShopPicker id="pCust" shops={customerOptions} value={customerId} onChange={(id) => changeParty(id, company || null)} company={company} allShops={inScope} />
        <span className="tag">{company ? en.shopPicker.forCompany(customerOptions.length, company) : en.shopPicker.help}</span>
        {customer?.blacklist && <span><Blacklisted customer={customer} reason /></span>}
      </div>
    </div>
    <div className="field"><span className="label" id="pMethod">{t.paidBy}</span>
      <div className="seg" role="radiogroup" aria-labelledby="pMethod" style={store.can.cheques ? undefined : { alignSelf: 'flex-start' }}>
        {(store.can.cheques ? ['Cash', 'Cheque'] as const : ['Cash'] as const).map((option) =>
          <button key={option} type="button" role="radio" aria-checked={method === option} className={method === option ? 'on' : undefined}
            onClick={() => setMethod(option)}>{option === 'Cash' ? t.cash : t.cheque}</button>)}
      </div></div>
    <div className="frow">
      <div className="field"><label htmlFor="pAmt">{t.amount} <Req /></label>
        <input id="pAmt" aria-required="true" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount({ key: partyKey, value: event.target.value })} /></div>
      <div className="field"><label htmlFor="pDate">{t.receivedOn} <Req /></label>
        <input id="pDate" aria-required="true" type="date" max={store.today} value={date} onChange={(event) => setDate(event.target.value)} /></div>
    </div>
    {method === 'Cheque' && <div className="frow">
      <div className="field"><label htmlFor="pChq">{t.chequeNo} <Req /></label>
        <input id="pChq" aria-required="true" inputMode="numeric" maxLength={store.chequeLength + 3} autoComplete="off"
          placeholder={store.chequeLength === 6 ? t.chequePlaceholder : t.chequePlaceholderDigits(store.chequeLength)} value={chequeNo} onChange={(event) => setChequeNo(event.target.value)} /></div>
      <div className="field"><label htmlFor="pBank">{t.bank} <Req /></label>
        {store.banks.length
          ? <select id="pBank" aria-required="true" value={bank} onChange={(event) => setBank(event.target.value)}>{store.banks.map((name) => <option key={name}>{name}</option>)}</select>
          : <span className="tag warn" id="pBank">{t.noBanks}</span>}</div>
      <div className="field"><label htmlFor="pBranch">{t.branch}</label>
        <input id="pBranch" autoComplete="off" value={branch} onChange={(event) => setBranch(event.target.value)} /></div>
      <div className="field"><label htmlFor="pChqDate">{t.chequeDate} <Req /></label>
        <input id="pChqDate" aria-required="true" type="date" value={chequeDate} onChange={(event) => setChequeDate(event.target.value)} /></div>
    </div>}
    {method === 'Cheque' && <span className="tag">{t.chequeHelp}</span>}
    {method === 'Cheque' && earlier?.cheque && (canRedeposit
      ? <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={redeposit} onChange={(event) => setRedeposit(event.target.checked)} /> {t.redeposit(earlier.id)}</label>
      : <span className="tag warn">{t.earlier(earlier.id, en.cheques.tabs[earlier.cheque.status])}</span>)}
    {credit > 0 && <span className="tag">{t.creditNow(formatMoney(credit), company)}</span>}
    <div className="alloc"><div className="alloc-h"><span>{t.apply}</span>
      {customer && <span className={left > 0 ? 'warn' : 'ok'}>{left > 0 ? t.notApplied(formatMoney(left)) : t.fully}</span>}</div>
      {!customer ? <div className="none">{t.pickShop}</div> : !shop.data ? <Waiting error={shop.error} retry={shop.retry} /> : openBills.length ? openBills.map((bill) => {
        const applied = plan.find((item) => item.bill === bill.ref)
        return <label key={bill.ref}>
          <input type="checkbox" checked={ticked.has(bill.ref)} onChange={(event) => toggle(bill.ref, event.target.checked)} />
          <span><b className="mono">{bill.no}</b> <span className="tag">{formatShortDate(bill.date)} · {bill.late > 0
            ? en.common.daysOverdue(bill.late) : t.due(formatShortDate(bill.due))}</span></span>
          <span className="b">{t.balance(formatMoney(bill.balance))}</span>
          <span className="a">{applied ? formatMoney(applied.amount) : en.common.none}</span>
        </label>
      }) : <div className="none">{t.noBills(customer?.name ?? '', company)}</div>}
    </div>
  </Modal>
}
