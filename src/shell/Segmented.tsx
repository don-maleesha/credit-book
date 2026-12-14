import { useRef, type KeyboardEvent } from 'react'

/** Segmented radio group: arrow keys move the selection (design spec section 8). */
export function Segmented<T extends string>({ options, value, onChange, ...name }: {
  options: { value: T; label: string }[]; value: T; onChange: (value: T) => void
} & ({ 'aria-label': string } | { 'aria-labelledby': string })) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (options.findIndex((option) => option.value === value) + step + options.length) % options.length
    onChange(options[next].value)
    buttons.current[next]?.focus()
  }

  return <div className="seg-wrap"><div className="seg" role="radiogroup" {...name} onKeyDown={onKeyDown}>
    {options.map((option, index) => <button key={option.value || 'all'} ref={(element) => { buttons.current[index] = element }}
      type="button" role="radio" aria-checked={value === option.value} tabIndex={value === option.value ? 0 : -1}
      className={value === option.value ? 'on' : undefined} onClick={() => onChange(option.value)}>
      {option.label}
    </button>)}
  </div></div>
}
