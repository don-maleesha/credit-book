import { en } from '../i18n/en'
import { setTheme, themes, useTheme } from '../store/theme'
import { Segmented } from './Segmented'

/** System, Light or Dark: in the side menu, at the foot of each page on phones, and on the sign-in page. */
export function ThemeSwitcher() {
  return <div className="theme no-print"><span aria-hidden="true">{en.theme.label}</span>
    <Segmented aria-label={en.theme.label} value={useTheme()} onChange={setTheme}
      options={themes.map((value) => ({ value, label: en.theme[value] }))} /></div>
}
