import { useEffect, useState } from 'react'

// رقم يعدّ من صفر لحد القيمة النهائية (النقاط في كارت النتيجة)
export function CountUp(props: { to: number; ms?: number; format(n: number): string }) {
  const { to, ms = 1300 } = props
  const [value, setValue] = useState(0)
  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const tick = (t: number): void => {
      const k = Math.min(1, (t - start) / ms)
      setValue(Math.round(to * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to, ms])
  return <>{props.format(value)}</>
}
