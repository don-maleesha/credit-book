import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { en } from '../i18n/en'
import { Button } from './ui'

/**
 * Asks before an important action (UX-9), with a plain-words summary.
 * Pass `reasonLabel` when the action needs a reason (cancel, reverse, bounce).
 * Modal layout follows design spec section 8: × and Esc close it, focus goes to the first field.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, danger, reasonLabel, onConfirm, onClose }: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  danger?: boolean
  reasonLabel?: string
  onConfirm: (reason: string) => Promise<void> | void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const reasonId = useId()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      setReason('')
      setError('')
      dialog.showModal()
      reasonRef.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  async function confirm() {
    if (busy) return
    if (reasonLabel && !reason.trim()) {
      setError(`Enter the ${reasonLabel.toLowerCase()}.`)
      reasonRef.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not finish. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const close = () => { if (!busy) onClose() }

  return <dialog ref={ref} className="dialog" aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); close() }}>
    <div className="dialog-h">
      <h2 id={titleId}>{title}</h2>
      <Button variant="ghost" className="icon-only" aria-label={en.common.close} onClick={close} disabled={busy}>×</Button>
    </div>
    <div className="dialog-b">
      {children}
      {reasonLabel && <div className="field">
        <label htmlFor={reasonId}>{reasonLabel}</label>
        <textarea id={reasonId} ref={reasonRef} value={reason} onChange={(event) => setReason(event.target.value)}
          aria-invalid={Boolean(error) || undefined} aria-describedby={error ? `${reasonId}-error` : undefined} />
        {error && <span className="error" id={`${reasonId}-error`}>{error}</span>}
      </div>}
    </div>
    <div className="dialog-f">
      {!reasonLabel && error && <p className="error" role="alert">{error}</p>}
      <Button onClick={close} disabled={busy}>{en.common.cancel}</Button>
      <Button variant={danger ? 'danger' : 'primary'} className={danger ? 'solid' : undefined}
        onClick={confirm} disabled={busy}>{busy ? en.common.saving : confirmLabel}</Button>
    </div>
  </dialog>
}
