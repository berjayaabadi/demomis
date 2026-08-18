import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '@/components/ui/sonner'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Mount <Toaster /> outside #root because #root > * applies
// transform: scale(0.8), which creates a new containing block for
// position:fixed and traps the toast inside the scaled subtree.
const toasterEl = document.createElement('div')
toasterEl.id = 'sonner-root'
toasterEl.style.position = 'fixed'
toasterEl.style.inset = '0'
toasterEl.style.pointerEvents = 'none'
toasterEl.style.zIndex = '2147483647'
document.body.appendChild(toasterEl)

createRoot(toasterEl).render(
  <Toaster />,
)
