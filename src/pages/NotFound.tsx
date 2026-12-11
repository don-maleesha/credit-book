import { Link } from 'react-router'
import { en } from '../i18n/en'

/** Any address the app does not know. It still has a heading, so screen readers can find the page title. */
export function NotFound() {
  return <>
    <div className="page-head"><div><h1>{en.app.notFoundTitle}</h1></div></div>
    <div className="empty">{en.app.notFound} <Link to="/">{en.app.goHome}</Link>.</div>
  </>
}
