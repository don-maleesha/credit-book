import { useRef, useState, type FormEvent } from 'react'
import { compareBills, parseAmount, previewCashPayment, type CashPayment } from './cash'
import type { Bill } from './ledger'

type Props = {
  bills: (Bill & { balance: number })[]
  today: string
  formatMoney: (amount: number) => string
  onSave: (payment: CashPayment) => Promise<void>
  onClose: () => void
}

export function CashPaymentForm({ bills, today, formatMoney, onSave, onClose }: Props) {
  const [selected, setSelected] = useState(() => bills.map((bill) => bill.reference))
  const [value, setValue] = useState('')
  const [receivedOn, setReceivedOn] = useState(today)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef<{ fingerprint: string; key: string } | null>(null)
  const amount = parseAmount(value)
  const preview = previewCashPayment(bills, selected, amount ?? 0)
  const scope = bills[0]
  const canSave = Boolean(amount && receivedOn && receivedOn <= today && preview.allocations.length && !preview.remaining)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!scope || pending || !canSave || !amount) return
    const billReferences = [...selected].sort()
    const fingerprint = JSON.stringify([billReferences, amount, receivedOn])
    if (request.current?.fingerprint !== fingerprint) {
      request.current = { fingerprint, key: crypto.randomUUID() }
    }
    setPending(true)
    setMessage('')
    try {
      await onSave({ requestKey: request.current.key, shop: scope.shop, company: scope.company, billReferences, amount, receivedOn })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not record the payment.')
    } finally {
      setPending(false)
    }
  }

  if (!scope) return null

  return <section className="cash-payment" aria-labelledby="payment-heading">
    <h2 id="payment-heading">Record cash payment</h2>
    <p>{scope.shop} · {scope.company}</p>
    <form onSubmit={submit}>
      <fieldset disabled={pending}>
        <legend>Payment details</legend>
        <label>Amount (LKR)<input value={value} onChange={(event) => setValue(event.target.value)} inputMode="decimal" required /></label>
        <label>Date received<input type="date" value={receivedOn} onChange={(event) => setReceivedOn(event.target.value)} max={today} required /></label>
        <fieldset>
          <legend>Open bills</legend>
          {[...bills].sort(compareBills).map((bill) => <label className="bill-choice" key={bill.reference}>
            <input type="checkbox" checked={selected.includes(bill.reference)} onChange={(event) => {
              const checked = event.target.checked
              setSelected((current) => checked ? [...current, bill.reference] : current.filter((ref) => ref !== bill.reference))
            }} />
            <span>{bill.reference} · {formatMoney(bill.balance)}</span>
            <strong>{formatMoney(preview.allocations.find((entry) => entry.billReference === bill.reference)?.amount ?? 0)} applied</strong>
          </label>)}
        </fieldset>
      </fieldset>
      {value && amount === null && <p>Enter a positive amount with up to two decimal places.</p>}
      {preview.remaining > 0 && <p>Unapplied amount {formatMoney(preview.remaining)}. Adjust the amount or selected bills.</p>}
      {message && <p role="alert">{message}</p>}
      <div className="payment-actions">
        <button disabled={!canSave || pending}>{pending ? 'Saving…' : 'Save cash payment'}</button>
        <button type="button" disabled={pending} onClick={onClose}>Close</button>
      </div>
    </form>
  </section>
}
