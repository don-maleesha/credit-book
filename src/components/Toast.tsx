import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

type ToastItem = { id: number; message: string; tone: 'default' | 'bad' }
type ShowToast = (message: string, tone?: ToastItem['tone']) => void

const ToastContext = createContext<ShowToast>(() => {})

/** Shows a short success message after every save (UX-9). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(0)

  const show = useCallback<ShowToast>((message, tone = 'default') => {
    const id = ++nextId.current
    setItems((current) => [...current.slice(-2), { id, message, tone }])
    window.setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 4000)
  }, [])

  return <ToastContext.Provider value={show}>
    {children}
    <div className="toasts" role="status" aria-live="polite">
      {items.map((item) => <div key={item.id} className={item.tone === 'bad' ? 'toast bad' : 'toast'}>{item.message}</div>)}
    </div>
  </ToastContext.Provider>
}

export function useToast() {
  return useContext(ToastContext)
}
