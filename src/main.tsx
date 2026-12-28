import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { installDomGuard } from './dom-guard'
import { installErrorLogging } from './errors'
import { CrashGuard } from './ui/crash'

installDomGuard()
installErrorLogging()

createRoot(document.getElementById('root')!).render(
  <CrashGuard>
    <App />
  </CrashGuard>,
)
