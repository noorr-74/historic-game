import { useState } from 'react'
import { GRADES, UNITS, type Grade } from '../content/grades'

// onSelect: أول ما يدوس على سنة، قبل التأكيد (عالمها يبدأ ينزل في الخلفية)
// اختيار السنة: زرارين، وبعدهم تأكيد لأن الطالب ما يقدرش يغيّرها بنفسه بعد كده
export function GradePick(props: { busy?: boolean; error?: string; onSelect(g: Grade): void; onPick(g: Grade): void }) {
  const [sel, setSel] = useState<Grade | null>(null)
  if (sel)
    return (
      <div className="login grade-pick">
        <div className="grade-title">إنت في {UNITS[sel].grade}؟</div>
        <p className="login-note">الأسئلة والترتيب هيبقوا بتوع سنتك، ومش هتقدر تغيّرها بعد كده.</p>
        {props.error && <p className="form-error">{props.error}</p>}
        <button type="button" disabled={props.busy} onClick={() => props.onPick(sel)}>
          {props.busy ? 'لحظة…' : 'أيوه، كمّل'}
        </button>
        <button type="button" className="secondary" disabled={props.busy} onClick={() => setSel(null)}>
          لأ، رجوع
        </button>
      </div>
    )
  return (
    <div className="login grade-pick">
      <div className="grade-title">إنت في سنة إيه؟</div>
      {GRADES.map((g) => (
        <button type="button" key={g} onClick={() => {
            setSel(g)
            props.onSelect(g)
          }}>
          {UNITS[g].grade}
        </button>
      ))}
    </div>
  )
}
