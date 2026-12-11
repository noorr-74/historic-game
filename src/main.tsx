import { createRoot } from 'react-dom/client'

function App() {
  return (
    <main>
      <h1>لعبة التاريخ</h1>
      <p>بيئة التطوير جاهزة.</p>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
