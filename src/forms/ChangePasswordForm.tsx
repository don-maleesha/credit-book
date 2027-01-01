import { useState } from 'react'
import { PasswordInput } from '../components/PasswordInput'
import { Modal, Req } from '../components/ui'
import { useToast } from '../components/Toast'
import { goodPassword } from '../domain/password'
import { en } from '../i18n/en'
import { useStore } from '../store'

const t = en.changePassword

/** FR-29: everyone changes their own password, and must know the current one. */
export function ChangePasswordForm({ onClose }: { onClose: () => void }) {
  const store = useStore()
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!current) return setMessage(t.noCurrent)
    if (!goodPassword(next)) return setMessage(t.weak)
    if (next !== again) return setMessage(t.different)
    if (next === current) return setMessage(t.same)
    setBusy(true)
    setMessage('')
    try {
      await store.changePassword?.(current, next)
      onClose()
      toast(t.done)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.failed)
      setBusy(false)
    }
  }

  const field = (id: string, label: string, show: string, value: string, change: (value: string) => void, autoComplete: string, help?: string) =>
    <div className="field"><label htmlFor={id}>{label} <Req /></label>
      <PasswordInput id={id} label={show} aria-required="true" aria-describedby={help && id + 'Help'} autoComplete={autoComplete} value={value} onChange={(event) => change(event.target.value)} />
      {help && <span className="tag" id={id + 'Help'}>{help}</span>}</div>

  return <Modal title={t.title} titleId="passwordTitle" onClose={onClose} onSubmit={save} message={message} submitLabel={t.submit} busy={busy}>
    {field('currentPassword', t.current, t.showCurrent, current, setCurrent, 'current-password')}
    {field('newPassword', t.next, t.showNext, next, setNext, 'new-password', t.help)}
    {field('newPasswordAgain', t.again, t.showAgain, again, setAgain, 'new-password')}
  </Modal>
}
