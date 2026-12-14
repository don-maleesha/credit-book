import { en } from '../i18n/en'
import { setTheme, themes, useTheme } from '../store/theme'
import { Segmented } from './Segmented'

/** System, Light or Dark: in the account panel at the top right, and on the sign-in page. */
export function ThemeSwitcher() {
  return <div className="theme no-print"><span aria-hidden="true">{en.theme.label}</span>
    <Segmented aria-label={en.theme.label} value={useTheme()} onChange={setTheme}
      options={themes.map((value) => ({ value, label: en.theme[value] }))} /></div>
}
