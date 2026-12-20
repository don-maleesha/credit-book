// The rule for staff passwords: long enough to be hard to guess, with letters and digits. 72 is the most
// bcrypt (Supabase Auth) reads. The Edge Function checks the same rule again: supabase/functions/users.
export function goodPassword(password: string) {
  return password.length >= 10 && new TextEncoder().encode(password).length <= 72 && /\p{L}/u.test(password) && /\d/.test(password)
}
