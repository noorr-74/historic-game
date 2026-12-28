// واجهة الديمو: كلام كل درس، والإيد اللي بتوري الحركة، وزرار التخطي، وكارت النهاية.
// المنطق (إمتى الوقت يقف وإيه الحركة المطلوبة) في game/tutorial.ts
import type { AnswerResult, RoundQuestion } from '../backend'
import type { Lesson, TutorialHud } from '../game/tutorial'
import type { WorldText } from '../content/worlds'

/** سؤال الديمو: مش من بنك الأسئلة، وما بيتبعتش للسيرفر ولا بيتحسب */
export const TUTORIAL_QUESTION: RoundQuestion = {
  id: 'tutorial',
  text: 'مين اللي بيجري ورا المهيب؟',
  choices: ['محمد علي باشا', 'رمسيس التاني', 'صلاح الدين الأيوبي', 'الخديوي إسماعيل'],
  level: 'easy',
}
const RIGHT = 0
/** نفس حساب النقاط بتاع السيرفر (hg_answer): 100 + لحد 50 على السرعة */
export function tutorialAnswer(choice: number | null, seconds: number): AnswerResult {
  const ok = choice === RIGHT
  return { ok, correct: RIGHT, points: ok ? 100 + Math.round(50 * Math.max(0, Math.min(1, (20 - seconds) / 18))) : 0 }
}

// الدروس اللي ليها نقطة في شريط التقدّم
const STEPS: Lesson[] = ['lanes', 'coins', 'jump', 'slide', 'question']

function words(t: TutorialHud, name: string, d: WorldText['demo']): { title: string; sub: string } {
  const side = t.hand === 'right' ? 'اسحب يمين و' : t.hand === 'left' ? 'اسحب شمال و' : ''
  switch (t.lesson) {
    case 'hello':
      return { title: `أهلًا يا ${name}!`, sub: 'ده تدريب سريع.. اهرب من محمد علي باشا اللي وراك!' }
    case 'lanes':
      return { title: 'اسحب يمين أو شمال', sub: d.lanes }
    case 'coins':
      return { title: `${side}لمّ العملات`, sub: 'بتشتري بيها حاجات من المحل' }
    case 'jump':
      return { title: 'اسحب لفوق', sub: d.jump }
    case 'slide':
      return { title: 'اسحب لتحت', sub: d.slide }
    case 'question':
      return { title: `${side}${d.question}`, sub: d.near }
    default:
      return { title: 'كل إجابة صح ليها هدية!', sub: '' }
  }
}

export function Tutorial(props: {
  t: TutorialHud
  name: string
  demo: WorldText['demo']
  /** كارت السؤال مفتوح */
  quiz: boolean
  starting: boolean
  onSkip(): void
  onPlay(): void
}) {
  const { t } = props
  if (t.lesson === 'done') {
    return (
      <div className="card-backdrop tut-end">
        <div className="result-card">
          <h2>كده إنت جاهز!</h2>
          <ul>
            <li>
              <span>🏰</span>جاوب الـ20 سؤال عشان {props.demo.goal}، والسرعة بتزيد معاك
            </li>
            <li>
              <span>❤️</span>كل خبطة بتضيّع محاولة من الـ3، ولو خلصوا محمد علي هيمسكك
            </li>
            <li>
              <span>🏆</span>نقاطك بتدخّلك ترتيب الأسبوع
            </li>
          </ul>
          <button className="primary" disabled={props.starting} onClick={props.onPlay}>
            {props.starting ? 'بنجهّز الأسئلة…' : 'يلا نلعب بجد!'}
          </button>
          <button className="home-btn" disabled={props.starting} onClick={props.onSkip}>
            🏠 الصفحة الرئيسية
          </button>
        </div>
      </div>
    )
  }
  const step = STEPS.indexOf(t.lesson)
  const { title, sub } = words(t, props.name, props.demo)
  return (
    <div className="tut">
      {t.hand && <div className="tut-dim" />}
      {t.tip && !props.quiz && (
        <div className="tut-tip" key={t.lesson + t.miss}>
          <div className="tut-title">{title}</div>
          {sub && <div className="tut-sub">{sub}</div>}
          {t.lesson === 'gift' && (
            <div className="tut-gifts">
              <div>
                <img src={`${import.meta.env.BASE_URL}assets/round/magnet-pickup.webp`} alt="" />
                <b>مغناطيس</b>يلمّ العملات
              </div>
              <div>
                <i>🛡️</i>
                <b>درع</b>يحميك من خبطة
              </div>
              <div>
                <i>❤️</i>
                <b>محاولة</b>زيادة ليك
              </div>
            </div>
          )}
          {step >= 0 && (
            <div className="tut-dots">
              {STEPS.map((s, i) => (
                <span key={s} className={i <= step ? 'on' : ''} />
              ))}
            </div>
          )}
        </div>
      )}
      {t.bravo && !t.tip && <div className="tut-bravo">برافو! 👏</div>}
      {t.hand && <Swipe dir={t.hand} />}
      <button className="tut-skip" onClick={props.onSkip}>
        تخطي
      </button>
    </div>
  )
}

/** إيد بتسحب في الاتجاه المطلوب، ووراها سهم */
function Swipe({ dir }: { dir: NonNullable<TutorialHud['hand']> }) {
  const turn = dir === 'up' ? -90 : dir === 'down' ? 90 : dir === 'left' ? 180 : 0
  const arrow = dir === 'side' ? 'M34 30H186M50 14 34 30l16 16M170 14l16 16-16 16' : 'M34 30H186M170 14l16 16-16 16'
  return (
    <div className={'tut-swipe ' + dir}>
      <svg className="tut-arrow" viewBox="0 0 220 60" style={{ rotate: `${turn}deg` }} aria-hidden="true">
        <path d={arrow} stroke="#1d4f57" strokeWidth="17" />
        <path d={arrow} stroke="#f2b429" strokeWidth="9" />
      </svg>
      <svg className="tut-hand" viewBox="0 0 64 78" aria-hidden="true">
        <path d="M25 10.5a6.5 6.5 0 0 1 13 0V33c0-7.5 11-7 11 .5V37c0-6.5 10-6 10 .5v14C59 65 50 75 37.5 75h-3C27 75 22.5 72 19 66.5L7 48c-4-6.5 3-12 8.5-7l9.5 8.5z" />
      </svg>
    </div>
  )
}
