import { useEffect, useRef } from 'react'

// ألعاب نارية بسيطة على canvas فوق السما في لقطة الوصول للقلعة وورا كارت الفوز
const COLORS = ['#ffd45a', '#ff6b5a', '#7fe0ff', '#ffffff', '#ff9e3d', '#b98cff']

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  color: string
}

export function Fireworks() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let last = performance.now()
    let nextBurst = 0
    const sparks: Spark[] = []
    const fit = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = canvas.clientWidth * dpr
      canvas.height = canvas.clientHeight * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    fit()
    const burst = (): void => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const x = w * (0.15 + Math.random() * 0.7)
      const y = h * (0.08 + Math.random() * 0.3)
      const color = COLORS[Math.floor(Math.random() * COLORS.length)]
      const n = 46
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.1
        const v = 70 + Math.random() * 90
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 1.1 + Math.random() * 0.5, color })
      }
    }
    const tick = (t: number): void => {
      const dt = Math.min(0.05, (t - last) / 1000)
      last = t
      nextBurst -= dt
      if (nextBurst <= 0) {
        burst()
        nextBurst = 0.45 + Math.random() * 0.5
      }
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)
      ctx.globalCompositeOperation = 'lighter'
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]
        s.life += dt
        if (s.life >= s.max) {
          sparks.splice(i, 1)
          continue
        }
        s.vy += 60 * dt
        s.vx *= 1 - 1.4 * dt
        s.vy *= 1 - 1.4 * dt
        s.x += s.vx * dt
        s.y += s.vy * dt
        const k = 1 - s.life / s.max
        ctx.globalAlpha = k
        ctx.fillStyle = s.color
        ctx.beginPath()
        ctx.arc(s.x, s.y, 1.2 + 1.6 * k, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    window.addEventListener('resize', fit)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', fit)
    }
  }, [])
  return <canvas ref={ref} className="fireworks" />
}
