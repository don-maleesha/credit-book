import { useMemo, useState } from 'react'
import { Blacklisted, Modal, parseRupees, Req, rupeesInput } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatMoney, formatShortDate } from '../domain/format'
import { en } from '../i18n/en'
import { allocate, chequeWarnings, dealsWith, earlierCheque, normalizeChequeNumber, shopCredit } from '../domain/model'
import { useCompany } from '../shell/company'
import { useStore, type NewPayment } from '../store'

const t = en.payment

/** Prototype openPay()/drawPay(): one payment covers one company, applied oldest first (UX-6). */
export function PaymentForm({ bill: focusRef, customer: customerHint, onClose }: { bill?: string; customer?: string; onClose: () => void }) {
  const store = useStore()
  const { company: scope } = useCompany()
  const toast = useToast()
  const { customers, bills } = store.ledger
  const [requestKey] = useState(() => crypto.randomUUID())

  const start = useMemo(() => {
    const focus = focusRef ? bills.find((bill) => bill.ref === focusRef) : undefined
    const worst = bills.filter((bill) => (!scope || bill.company === scope) && bill.balance > 0).sort((a, b) => b.late - a.late)[0]
    const customer = focus?.customer ?? customerHint ?? worst?.customer ?? customers[0]?.id ?? ''
    const oldest = bills.filter((bill) => bill.customer === customer && bill.balance > 0).sort((a, b) => (a.date < b.date ? -1 : 1))[0]
    const company = focus?.company ?? (scope || oldest?.company || '')
    const own = customers.find((item) => item.id === customer)?.companies ?? []
    return { customer, company: own.includes(company) ? company : own[0] ?? '' }
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [customerId, setCustomerId] = useState(start.customer)
  const [company, setCompany] = useState(start.company)
  const [method, setMethod] = useState<'Cash' | 'Cheque'>('Cash')
  const openBills = bills.filter((bill) => bill.customer === customerId && bill.company === company && bill.balance > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const [ticked, setTicked] = useState(() => new Set(focusRef ? [focusRef] : openBills.map((bill) => bill.ref)))
  const [amount, setAmount] = useState(() => rupeesInput(focusRef ? openBills.find((bill) => bill.ref === focusRef)?.balance ?? 0 : openBills.reduce((total, bill) => total + bill.balance, 0)))
  const [date, setDate] = useState(store.today)
  const [chequeNo, setChequeNo] = useState('')
  const [bank, setBank] = useState(store.banks[0] ?? '')
  const [branch, setBranch] = useState('')
  const [chequeDate, setChequeDate] = useState(store.today)
  const [redeposit, setRedeposit] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone?: 'warn' }>({ text: '' })
  const [accepted, setAccepted] = useState('')
  const [busy, setBusy] = useState(false)

  const customer = customers.find((item) => item.id === customerId)
  const cents = parseRupees(amount)
  const { plan, left } = allocate(openBills, ticked, cents)
  const credit = shopCredit(store.ledger.payments, customerId, company)
  // BR-7: show the earlier payment with the same cheque; a returned one can be presented again.
  const typedNo = method === 'Cheque' ? normalizeChequeNumber(chequeNo, store.chequeLength) : null
  const earlier = typedNo && bank ? earlierCheque(store.ledger.payments, typedNo, bank) : undefined
  const canRedeposit = earlier?.cheque?.status === 'Bounced' && earlier.customer === customerId

  function changeParty(nextCustomer: string, nextCompany: string) {
    const own = customers.find((item) => item.id === nextCustomer)?.companies ?? []
    const validCompany = own.includes(nextCompany) ? nextCompany : own[0] ?? ''
    const next = bills.filter((bill) => bill.customer === nextCustomer && bill.company === validCompany && bill.balance > 0)
    setCustomerId(nextCustomer)
    setCompany(validCompany)
    setTicked(new Set(next.map((bill) => bill.ref)))
    setAmount(rupeesInput(next.reduce((total, bill) => total + bill.balance, 0)))
  }
  function toggle(ref: string, on: boolean) {
    const next = new Set(ticked)
    if (on) next.add(ref)
    else next.delete(ref)
    setTicked(next)
  }

  async function save() {
    if (cents <= 0) return setMessage({ text: t.noAmount })
    if (!plan.length) return setMessage({ text: t.noTick })
    if ((date || store.today) > store.today) return setMessage({ text: t.futureDate })
    let cheque: NonNullable<NewPayment['cheque']> | undefined
    if (method === 'Cheque') {
      const no = normalizeChequeNumber(chequeNo, store.chequeLength)
      if (!no) return setMessage({ text: t.badCheque(store.chequeLength) })
      if (!bank) return setMessage({ text: store.banks.length ? t.noBank : t.noBanks })
      const redepositOf = canRedeposit && redeposit ? earlier!.id : undefined
      cheque = { no, bank, branch: branch.trim(), date: chequeDate || store.today, redepositOf }
      // Saying it is the returned cheque presented again answers the duplicate warning.
      const warnings = chequeWarnings(store.ledger.payments, no, bank, cheque.date, store.today).filter((warning) => !(warning === 'duplicate' && redepositOf))
      const key = warnings.join() + no + bank + cheque.date
      if (warnings.length && accepted !== key) {
        setAccepted(key)
        const texts = warnings.map((warning) => warning === 'duplicate' && earlier?.cheque ? `${t.warnings.duplicate} ${t.earlier(earlier.id, en.cheques.tabs[earlier.cheque.status])}` : t.warnings[warning])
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

  const customerOptions = customers.filter((item) => item.id === customerId || dealsWith(item, scope))
  return <Modal title={t.title} titleId="payTitle" onClose={onClose} onSubmit={save} message={message.text} messageTone={message.tone} submitLabel={t.submit} busy={busy} focus="pAmt">
    <div className="frow">
      <div className="field"><label htmlFor="pCust">{en.forms.customer} <Req /></label>
        <select id="pCust" aria-required="true" value={customerId} onChange={(event) => changeParty(event.target.value, company)}>
          {customerOptions.map((item) => <option key={item.id} value={item.id}>{item.name}, {item.town}</option>)}
        </select>
        {customer?.blacklist && <span><Blacklisted customer={customer} reason /></span>}
      </div>
      <div className="field"><label htmlFor="pCo">{en.forms.company} <Req /></label>
        <select id="pCo" aria-required="true" value={company} onChange={(event) => changeParty(customerId, event.target.value)}>
          {(customer?.companies ?? []).map((name) => <option key={name}>{name}</option>)}
        </select></div>
    </div>
    <div className="field"><span className="label" id="pMethod">{t.paidBy}</span>
      <div className="seg" role="radiogroup" aria-labelledby="pMethod" style={store.can.cheques ? undefined : { alignSelf: 'flex-start' }}>
        {(store.can.cheques ? ['Cash', 'Cheque'] as const : ['Cash'] as const).map((option) =>
          <button key={option} type="button" role="radio" aria-checked={method === option} className={method === option ? 'on' : undefined}
            onClick={() => setMethod(option)}>{option === 'Cash' ? t.cash : t.cheque}</button>)}
      </div></div>
    <div className="frow">
      <div className="field"><label htmlFor="pAmt">{t.amount} <Req /></label>
        <input id="pAmt" aria-required="true" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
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
      <span className={left > 0 ? 'warn' : 'ok'}>{left > 0 ? t.notApplied(formatMoney(left)) : t.fully}</span></div>
      {openBills.length ? openBills.map((bill) => {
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
