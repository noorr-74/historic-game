import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { installErrorLogging } from './errors'

installErrorLogging()

createRoot(document.getElementById('root')!).render(<App />)
