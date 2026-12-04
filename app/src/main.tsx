import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './five08/tokens.css'
import './index.css'
import App from './App.tsx'
import { followReducedMotion } from './ui/spring'

followReducedMotion()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
