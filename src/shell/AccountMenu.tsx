import { useEffect, useId, useRef, useState } from 'react'
import { en } from '../i18n/en'
import { useStore } from '../store'
import { ThemeSwitcher } from './ThemeSwitcher'

/**
 * Who is signed in, at the top right. It opens a small panel with the full name, the role, the
 * theme, Change password and, last and set apart so it is not pressed by accident, Sign out (not in test mode, where
 * nobody is signed in). On phones the panel opens above the tab bar, within reach of a thumb. Esc, a click elsewhere or tabbing out closes it.
 */
export function AccountMenu({ onSignOut, onChangePassword }: { onSignOut?: () => void; onChangePassword?: () => void }) {
  const { user } = useStore()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  // An account without a name shows its email; the button has room for the part before the @.
  const short = user.name.split('@')[0]
  const role = user.isOwner ? en.roles.owner : en.roles.clerk

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return <div className="account" ref={box}
    onBlur={(event) => { if (event.relatedTarget && !box.current?.contains(event.relatedTarget as Node)) setOpen(false) }}>
    <button type="button" className="account-btn" ref={button} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <span className="avatar" aria-hidden="true">{short.slice(0, 1).toUpperCase()}</span>
      <span className="visually-hidden">{en.topbar.account} </span><span className="account-name">{short}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    {open && <div className="account-menu" id={id} role="group" aria-label={en.topbar.accountDetails}>
      <div className="account-who"><b>{user.name}</b><span>{role}</span></div>
      <ThemeSwitcher />
      {onChangePassword && <div className="account-row"><button type="button" className="btn" onClick={() => {
        // Back to the button that stays on the page, so closing the form returns there.
        button.current?.focus()
        setOpen(false)
        onChangePassword()
      }}>{en.topbar.changePassword}</button></div>}
      {onSignOut && <div className="account-row"><button type="button" className="btn" onClick={onSignOut}>{en.topbar.signOut}</button></div>}
    </div>}
  </div>
}
