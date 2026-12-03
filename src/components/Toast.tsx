import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

type ShowToast = (message: string) => void

const ToastContext = createContext<ShowToast>(() => {})

/** One toast at a time, bottom centre, for about 3 seconds (prototype toast(); UX-9). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  const timer = useRef(0)

  const show = useCallback<ShowToast>((text) => {
    setMessage(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 3200)
  }, [])

  return <ToastContext.Provider value={show}>
    {children}
    <div role="status" aria-live="polite">{message && <div className="toast" key={message}>{message}</div>}</div>
  </ToastContext.Provider>
}

export function useToast() {
  return useContext(ToastContext)
}
