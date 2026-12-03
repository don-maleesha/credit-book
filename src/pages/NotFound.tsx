import { Link } from 'react-router'
import { en } from '../i18n/en'

export function NotFound() {
  return <div className="empty">{en.app.notFound} <Link to="/">{en.app.goHome}</Link>.</div>
}
