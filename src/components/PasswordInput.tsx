import { useState, type InputHTMLAttributes } from 'react'
import { en } from '../i18n/en'

const t = en.passwordInput

/**
 * A password box with an eye button that shows what was typed, so a mistake can be spotted before
 * sending. The button keeps one name ("Show password") and is pressed or not (aria-pressed), which
 * screen readers announce. Give each box its own `label` when a form has more than one, so the
 * buttons are told apart (for example "Show new password"). Only the input's type changes, so the name, autocomplete and the
 * password manager keep working.
 */
export function PasswordInput({ id, label = t.show, ...input }: { id: string, label?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'>) {
  const [shown, setShown] = useState(false)
  return <div className="password-box">
    <input id={id} {...input} type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
    <button type="button" className="password-eye" aria-label={label} aria-pressed={shown} aria-controls={id}
      title={shown ? t.hide : t.show} onClick={() => setShown(!shown)}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
        {shown && <path d="M3 3l18 18" />}
      </svg>
    </button>
  </div>
}
