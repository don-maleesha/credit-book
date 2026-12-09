import { useState } from 'react'
import { useToast } from '../components/Toast'
import { BounceForm, UndoChequeForm } from '../forms/ConfirmForms'
import { en } from '../i18n/en'
import { daysBetween, type ChequeStatus, type Payment } from '../domain/model'
import { useStore } from '../store'

/** BR-3: the status each step goes back to when the owner undoes it (FR-37). */
const previous: Partial<Record<ChequeStatus, ChequeStatus>> = { Deposited: 'Received', Cleared: 'Deposited', Bounced: 'Deposited' }

/** Prototype chqActions(): Deposit once the cheque date arrives; Cleared or Bounced once deposited. The owner can undo the last step. */
export function ChequeActions({ payment }: { payment: Payment }) {
  const store = useStore()
  const toast = useToast()
  const [open, setOpen] = useState<'bounce' | 'undo' | null>(null)
  const [busy, setBusy] = useState(false)
  const cheque = payment.cheque
  if (!cheque || !store.can.cheques || payment.reversed) return null
  const back = previous[cheque.status]

  async function mark(to: 'Deposited' | 'Cleared') {
    setBusy(true)
    try {
      await store.setCheque(payment.id, to)
      toast(en.cheques.markedTo(cheque!.no, to))
    } catch (error) {
      toast(error instanceof Error ? error.message : en.forms.failed)
    } finally {
      setBusy(false)
    }
  }

  return <span style={{ display: 'inline-flex', gap: 6 }}>
    {/* A post-dated cheque cannot be deposited before its date (BR-3), so it gets no button. */}
    {cheque.status === 'Received' && daysBetween(cheque.date, store.today) <= 0 &&
      <button type="button" className="btn sm" disabled={busy} onClick={() => mark('Deposited')}>{en.cheques.deposit}</button>}
    {cheque.status === 'Deposited' && <>
      <button type="button" className="btn sm" disabled={busy} onClick={() => mark('Cleared')}>{en.cheques.cleared}</button>
      <button type="button" className="btn sm danger" disabled={busy} onClick={() => setOpen('bounce')}>{en.cheques.bounced}</button>
    </>}
    {store.user.isOwner && back &&
      <button type="button" className="btn sm" aria-label={en.cheques.undoLabel(cheque.no)} onClick={() => setOpen('undo')}>{en.cheques.undo}</button>}
    {open === 'bounce' && <BounceForm payment={payment} onClose={() => setOpen(null)} />}
    {open === 'undo' && back && <UndoChequeForm payment={payment} to={back} onClose={() => setOpen(null)} />}
  </span>
}
