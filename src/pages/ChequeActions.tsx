import { useState } from 'react'
import { useToast } from '../components/Toast'
import { BounceForm } from '../forms/ConfirmForms'
import { en } from '../i18n/en'
import { daysBetween, type Payment } from '../model'
import { useStore } from '../store'

/** Prototype chqActions(): Deposit once the cheque date arrives; Cleared or Bounced once deposited. */
export function ChequeActions({ payment }: { payment: Payment }) {
  const store = useStore()
  const toast = useToast()
  const [bouncing, setBouncing] = useState(false)
  const cheque = payment.cheque
  if (!cheque || !store.can.cheques) return null

  async function mark(to: 'Deposited' | 'Cleared') {
    await store.setCheque(payment.id, to)
    toast(en.cheques.markedTo(cheque!.no, to))
  }

  if (cheque.status === 'Received') {
    // A post-dated cheque cannot be deposited before its date (SRS), so it gets no button.
    return daysBetween(cheque.date, store.today) <= 0
      ? <button type="button" className="btn sm" onClick={() => mark('Deposited')}>{en.cheques.deposit}</button> : null
  }
  if (cheque.status === 'Deposited') {
    return <span style={{ display: 'inline-flex', gap: 6 }}>
      <button type="button" className="btn sm" onClick={() => mark('Cleared')}>{en.cheques.cleared}</button>
      <button type="button" className="btn sm danger" onClick={() => setBouncing(true)}>{en.cheques.bounced}</button>
      {bouncing && <BounceForm payment={payment} onClose={() => setBouncing(false)} />}
    </span>
  }
  return null
}
