import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { installErrorLogging } from './errors'
import { CrashGuard } from './ui/crash'

installErrorLogging()

createRoot(document.getElementById('root')!).render(
  <CrashGuard>
    <App />
  </CrashGuard>,
)
