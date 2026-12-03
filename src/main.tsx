import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { ToastProvider } from './components/Toast'
import './styles/tokens.css'
import './styles/base.css'
import './styles/legacy.css'

createRoot(document.getElementById('root')!).render(<StrictMode>
  <BrowserRouter>
    <ToastProvider>
      <App />
    </ToastProvider>
  </BrowserRouter>
</StrictMode>)
