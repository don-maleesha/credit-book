// FR-27: staff sign in with a username, but Supabase Auth only knows emails. So a username becomes a
// hidden email at a domain that can never exist (.invalid is reserved), and no mail is ever sent to it.
// add_user in supabase/migrations/202612170001_users.sql checks for the same domain.
export const usernameDomain = '@users.creditbook.invalid'

/** What the person typed, as the email Supabase Auth expects. A real email is used as it is. */
export function loginEmail(typed: string) {
  const text = typed.trim()
  return text.includes('@') ? text : text.toLowerCase() + usernameDomain
}

/** The other way round, for the screen: the hidden part is never shown. */
export const signInName = (email: string) => (email.endsWith(usernameDomain) ? email.slice(0, -usernameDomain.length) : email)

/** The same rule as the username check in the database. */
export const validUsername = (username: string) =>
  /^[a-z][a-z0-9]*([._-][a-z0-9]+)*$/.test(username) && username.length >= 3 && username.length <= 30
