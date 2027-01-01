import { useCallback, useEffect, useRef, useState } from 'react'
import { PasswordInput } from '../components/PasswordInput'
import { Modal, Req, TableWrap } from '../components/ui'
import { useToast } from '../components/Toast'
import { goodPassword } from '../domain/password'
import { validUsername } from '../domain/signIn'
import { en } from '../i18n/en'
import { useStore, type UserAdmin, type UserRow } from '../store'
import { NotFound } from './NotFound'
import { SettingsTabs } from './SettingsTabs'

const t = en.users
const label = (user: UserRow) => user.name || user.signIn
type Open = { kind: 'add' } | { kind: 'edit' | 'password' | 'deactivate'; user: UserRow } | null

/** Settings > Users, owner only (FR-28, FR-29). People are never deleted, only deactivated. */
export function Users() {
  const store = useStore()
  const toast = useToast()
  const [rows, setRows] = useState<UserRow[] | null>(null)
  const [failed, setFailed] = useState('')
  const [open, setOpen] = useState<Open>(null)
  const [busy, setBusy] = useState(false)
  const admin = store.user.isOwner ? store.userAdmin : null

  // Only the latest request may update the list, so an older, slower answer cannot overwrite a newer one.
  const latest = useRef(0)
  const load = useCallback(() => {
    const request = ++latest.current
    admin?.list().then(
      (list) => { if (request === latest.current) { setRows(list); setFailed('') } },
      (error: Error) => { if (request === latest.current) setFailed(error.message) },
    )
  }, [admin])
  useEffect(load, [load])

  if (!store.user.isOwner) return <NotFound />

  async function reactivate(user: UserRow) {
    if (!admin) return
    setBusy(true)
    try {
      await admin.setActive(user.id, true)
      toast(t.reactivated(label(user)))
    } catch (error) {
      toast(error instanceof Error ? error.message : en.forms.failed)
    } finally {
      setBusy(false)
    }
  }

  const close = () => setOpen(null)
  return <>
    <SettingsTabs />
    <div className="page-head"><div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
      {admin && <button type="button" className="btn primary" onClick={() => setOpen({ kind: 'add' })}>{t.add}</button>}</div>
    <section className="panel" aria-label={t.title}>
      {!admin ? <div className="empty">{t.demo}</div>
        : failed ? <div className="empty" role="alert">{failed}</div>
        : !rows ? <div className="empty" role="status">{en.app.loading}</div>
        : <TableWrap><table>
          <thead><tr><th>{t.columns.name}</th><th>{t.columns.signIn}</th><th>{t.columns.role}</th><th>{t.columns.status}</th><th><span className="visually-hidden">{en.app.actions}</span></th></tr></thead>
          <tbody>{rows.map((user) => <tr key={user.id}>
            <td className="wrap"><b style={{ fontWeight: 600 }}>{user.name || en.common.none}</b>{user.isYou && <span className="sub">{t.you}</span>}</td>
            <td className="wrap">{user.signIn}</td>
            <td>{en.roles[user.role]}</td>
            <td>{user.active ? <span className="pill p-paid">{en.settings.active}</span> : <span className="pill p-pending">{en.settings.inactive}</span>}</td>
            <td className="r"><span className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
              <button type="button" className="btn sm" aria-label={t.editUser(label(user))} onClick={() => setOpen({ kind: 'edit', user })}>{en.settings.edit}</button>
              {!user.isYou && user.active && <button type="button" className="btn sm" aria-label={t.resetUser(label(user))} onClick={() => setOpen({ kind: 'password', user })}>{t.reset}</button>}
              {!user.isYou && (user.active
                ? <button type="button" className="btn sm" aria-label={t.deactivateUser(label(user))} onClick={() => setOpen({ kind: 'deactivate', user })}>{en.settings.deactivate}</button>
                : <button type="button" className="btn sm" disabled={busy} aria-label={t.reactivateUser(label(user))} onClick={() => reactivate(user)}>{en.settings.reactivate}</button>)}
            </span></td>
          </tr>)}</tbody>
        </table></TableWrap>}
    </section>
    {admin && <p className="tag" style={{ marginTop: 12 }}>{t.help}</p>}
    {admin && (open?.kind === 'add' || open?.kind === 'edit') && <UserForm admin={admin} user={open.kind === 'edit' ? open.user : undefined} onClose={close} />}
    {admin && open?.kind === 'password' && <PasswordForm admin={admin} user={open.user} onClose={close} />}
    {admin && open?.kind === 'deactivate' && <DeactivateUser admin={admin} user={open.user} onClose={close} />}
  </>
}

/** Runs a save: closes and says so when it worked, shows the reason in the form when it did not. */
function useSave(onClose: () => void) {
  const toast = useToast()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(action: () => Promise<void>, done: string) {
    setBusy(true)
    setMessage('')
    try {
      await action()
      onClose()
      toast(done)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : en.forms.failed)
      setBusy(false)
    }
  }
  return { message, setMessage, busy, save }
}

// The owner chooses the password and passes it on. It is hidden like any password (someone may be
// looking at the screen); the eye button shows it to check before saving. "new-password" stops the
// browser filling in the owner's own saved password here.
function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <div className="field"><label htmlFor="userPassword">{t.password} <Req /></label>
    <PasswordInput id="userPassword" aria-required="true" aria-describedby="userPasswordHelp" autoComplete="new-password"
      value={value} onChange={(event) => onChange(event.target.value)} />
    <span className="tag" id="userPasswordHelp">{t.passwordHelp}</span></div>
}

function UserForm({ admin, user, onClose }: { admin: UserAdmin; user?: UserRow; onClose: () => void }) {
  const [name, setName] = useState(user?.name ?? '')
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<UserRow['role']>(user?.role ?? 'clerk')
  const [password, setPassword] = useState('')
  const { message, setMessage, busy, save } = useSave(onClose)
  const typed = username.trim().toLowerCase()

  function submit() {
    const clean = name.trim()
    if (!clean) return setMessage(t.noName)
    if (user) return save(() => admin.update(user.id, clean, role), t.updated(clean))
    if (!validUsername(typed)) return setMessage(t.badUsername)
    if (!goodPassword(password)) return setMessage(t.problems.weak_password)
    return save(() => admin.add({ name: clean, username: typed, role, password }), t.added(clean, typed))
  }

  return <Modal title={user ? t.editTitle : t.addTitle} titleId="userTitle" onClose={onClose} onSubmit={submit} message={message}
    submitLabel={user ? en.settings.saveChanges : t.addSubmit} busy={busy}>
    <div className="field"><label htmlFor="userName">{t.name} <Req /></label>
      <input id="userName" aria-required="true" autoComplete="off" placeholder={t.namePlaceholder} value={name} onChange={(event) => setName(event.target.value)} />
      <span className="tag">{t.nameHelp}</span></div>
    {!user && <div className="field"><label htmlFor="userUsername">{t.username} <Req /></label>
      <input id="userUsername" aria-required="true" aria-describedby="userUsernameHelp" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={t.usernamePlaceholder}
        value={username} onChange={(event) => setUsername(event.target.value)} />
      <span className="tag" id="userUsernameHelp">{validUsername(typed) ? t.willSignIn(typed) : t.usernameHelp}</span></div>}
    {user?.isYou ? <p className="tag" style={{ margin: 0 }}>{t.ownRole}</p>
      : <div className="field"><label htmlFor="userRole">{t.role} <Req /></label>
        <select id="userRole" aria-required="true" value={role} onChange={(event) => setRole(event.target.value as UserRow['role'])}>
          <option value="clerk">{en.roles.clerk}</option><option value="owner">{en.roles.owner}</option>
        </select>
        <span className="tag">{t.roleHelp[role]}</span></div>}
    {!user && <PasswordField value={password} onChange={setPassword} />}
  </Modal>
}

function PasswordForm({ admin, user, onClose }: { admin: UserAdmin; user: UserRow; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const { message, setMessage, busy, save } = useSave(onClose)
  return <Modal title={t.resetTitle} titleId="userPasswordTitle" onClose={onClose} message={message} submitLabel={t.resetSubmit} busy={busy}
    onSubmit={() => (goodPassword(password) ? save(() => admin.resetPassword(user.id, password), t.resetDone(label(user))) : setMessage(t.problems.weak_password))}>
    <p style={{ margin: 0 }}>{t.resetSummary(label(user))}</p>
    <PasswordField value={password} onChange={setPassword} />
  </Modal>
}

/** UX-9: asks first, with a plain summary. */
function DeactivateUser({ admin, user, onClose }: { admin: UserAdmin; user: UserRow; onClose: () => void }) {
  const { message, busy, save } = useSave(onClose)
  return <Modal title={t.deactivateTitle} titleId="userOffTitle" onClose={onClose} message={message} submitLabel={en.settings.deactivate} busy={busy} danger
    onSubmit={() => save(() => admin.setActive(user.id, false), t.deactivated(label(user)))}>
    <p style={{ margin: 0 }}>{t.deactivateSummary(label(user))}</p>
  </Modal>
}
