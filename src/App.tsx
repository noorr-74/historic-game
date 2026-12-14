import { useCallback, useEffect, useRef, useState } from 'react'
import { Game, MAX_LIVES, WORLD_SECONDS, type Hud, type RewardKind } from './game/Game'

const REWARD_TEXT: Record<RewardKind, string> = {
  double: 'دبل السكور ١٠ ثوانٍ!',
  life: 'محاولة إضافية!',
  shield: 'درع حماية!',
}

interface Question {
  text: string
  choices: string[]
  correct: number
}

// أسئلة تجريبية فقط لاختبار الآلية. الأسئلة الحقيقية يزودنا بها المدرس.
const SAMPLE_QUESTIONS: Question[] = [
  { text: 'في أي عام بدأت الحملة الفرنسية على مصر؟', choices: ['١٧٨٩ م', '١٧٩٨ م', '١٨٠١ م', '١٨٠٥ م'], correct: 1 },
  { text: 'سؤال تجريبي رقم ٢: اختر الإجابة الأولى.', choices: ['الإجابة الأولى', 'الإجابة الثانية', 'الإجابة الثالثة', 'الإجابة الرابعة'], correct: 0 },
  { text: 'سؤال تجريبي رقم ٣: اختر الإجابة الثالثة.', choices: ['الإجابة الأولى', 'الإجابة الثانية', 'الإجابة الثالثة', 'الإجابة الرابعة'], correct: 2 },
  { text: 'سؤال تجريبي رقم ٤: اختر الإجابة الرابعة.', choices: ['الإجابة الأولى', 'الإجابة الثانية', 'الإجابة الثالثة', 'الإجابة الرابعة'], correct: 3 },
]
const ANSWER_SECONDS = 30

// صور المشاهد (بخلفية شفافة): لقطة البداية، ولقطات الإمساك القريبة بالتتابع حسب زمن لقطة الإمساك
const SCENE_FILES = ['teacher-intro', 'ali-intro', 'catch-close']
// لقطة الإمساك: أفضل صورة فقط (الوجهان كبيران وواضحان واليد على الياقة)، تبدأ لما يصل محمد علي للمستر
const CATCH_SEQ = [{ img: 'catch-close', from: 0.9, to: 99 }]
// حوار لقطة الإمساك (يُختار زوج عشوائي كل مرة): محمد علي يتشفى والمستر يعتذر بخفة دم
const CATCH_LINES: Array<{ ali: string; teacher: string }> = [
  { ali: 'قلت لك مفيش مفر يا مهيب! أنا اللي حكمت مصر!', teacher: 'حاضر يا باشا.. هراجع الدرس تاني!' },
  { ali: 'مين يقدر يوقف محمد علي يا مهيب؟! ولا حد!', teacher: 'أنا يا باشا.. بس مش دلوقتي!' },
]
// صيحات محمد علي لما يجري خلف المدرس بعد تعثره عند حافة الطريق
const EDGE_LINES = ['استنى يا مهيب! مش هتفلت مني!', 'رايح فين يا مهيب؟! أنا وراك!', 'وقّف يا مهيب.. لسه الحساب!']
const sceneUrl = (name: string): string => `${import.meta.env.BASE_URL}assets/scenes/${name}.webp`

const ar = (n: number): string => n.toLocaleString('ar-EG')

const INITIAL_HUD: Hud = {
  phase: 'ready', lives: MAX_LIVES, score: 0, coins: 0, worldTime: 0, countdown: 3, doubleLeft: 0, shieldLeft: 0,
  loading: true, worldIndex: 0, worldCount: 3, worldName: '', final: false, finalLeft: 0, catchT: -1, bumpT: -1,
}

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null)
  const gameRef = useRef<Game | null>(null)
  const [hud, setHud] = useState<Hud>(INITIAL_HUD)
  const [question, setQuestion] = useState<Question | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(ANSWER_SECONDS)
  const [reward, setReward] = useState<RewardKind | null>(null)
  const rewardTimer = useRef<number>(0)
  const [gateToast, setGateToast] = useState('')
  const [scenesOk, setScenesOk] = useState(false)
  const [introShown, setIntroShown] = useState(true)
  const stageKey = `${hud.worldIndex}-${hud.final}`
  const prevStage = useRef(stageKey)

  // رسالة قصيرة عند عبور البوابة
  useEffect(() => {
    if (prevStage.current === stageKey) return
    prevStage.current = stageKey
    if (hud.phase === 'ready' || hud.phase === 'countdown') return
    setGateToast(hud.final ? 'التحدي الأخير!' : hud.worldName)
    const id = window.setTimeout(() => setGateToast(''), 2200)
    return () => window.clearTimeout(id)
  }, [stageKey, hud.final, hud.phase, hud.worldName])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const game = new Game(mount, {
      onHud: setHud,
      onReward: (kind) => {
        setReward(kind)
        window.clearTimeout(rewardTimer.current)
        rewardTimer.current = window.setTimeout(() => setReward(null), 1800)
      },
      onQuestion: (i) => {
        setQuestion(SAMPLE_QUESTIONS[i % SAMPLE_QUESTIONS.length])
        setSecondsLeft(ANSWER_SECONDS)
      },
    })
    gameRef.current = game
    // نحمّل صور المشاهد؛ إن فشل شيء نبقى على المجسمات ثلاثية الأبعاد كما كانت
    let cancelled = false
    Promise.all(
      SCENE_FILES.map((n) => {
        const img = new Image()
        img.src = sceneUrl(n)
        return img.decode()
      }),
    )
      .then(() => {
        if (!cancelled) setScenesOk(true)
      })
      .catch((e) => {
        console.warn('scene images failed, keeping the 3D intro', e)
        game.setSceneMode(false)
      })
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game
    return () => {
      cancelled = true
      game.dispose()
      gameRef.current = null
    }
  }, [])

  const answer = useCallback((correct: boolean) => {
    setQuestion(null)
    gameRef.current?.answerQuestion(correct)
  }, [])

  useEffect(() => {
    if (!question) return
    const id = window.setInterval(() => setSecondsLeft((s) => s - 1), 1000)
    return () => window.clearInterval(id)
  }, [question])

  useEffect(() => {
    if (question && secondsLeft <= 0) answer(false)
  }, [question, secondsLeft, answer])

  const introOn = scenesOk && hud.phase === 'ready'
  useEffect(() => {
    if (introOn) {
      setIntroShown(true)
      return
    }
    const id = window.setTimeout(() => setIntroShown(false), 500)
    return () => window.clearTimeout(id)
  }, [introOn])
  const [lineIdx, setLineIdx] = useState(0)
  const catching = hud.catchT >= 0
  const wasCatching = useRef(false)
  useEffect(() => {
    if (catching && !wasCatching.current) setLineIdx(Math.floor(Math.random() * CATCH_LINES.length))
    wasCatching.current = catching
  }, [catching])
  const lines = CATCH_LINES[lineIdx % CATCH_LINES.length]
  const [edgeIdx, setEdgeIdx] = useState(0)
  const edgeOn = hud.bumpT >= 0
  const wasEdge = useRef(false)
  useEffect(() => {
    if (edgeOn && !wasEdge.current) setEdgeIdx(Math.floor(Math.random() * EDGE_LINES.length))
    wasEdge.current = edgeOn
  }, [edgeOn])
  const catchCard = scenesOk && hud.catchT >= 0 ? CATCH_SEQ.find((s) => hud.catchT >= s.from && hud.catchT < s.to) : undefined

  const playing = hud.phase !== 'ready' && hud.phase !== 'over' && hud.phase !== 'complete'

  return (
    <div className="stage">
      <div className="viewport" ref={mountRef} />

      {playing && (
        <div className="hud">
          <div className="hud-item">{'❤'.repeat(hud.lives)}{'♡'.repeat(MAX_LIVES - hud.lives)}</div>
          <div className="hud-item">النقاط {ar(hud.score)}</div>
          <div className="hud-item">🪙 {ar(hud.coins)}</div>
          <div className="hud-time">
            {hud.final ? `التحدي الأخير ${ar(hud.finalLeft)} ث` : `${ar(WORLD_SECONDS - hud.worldTime)} ث`}
          </div>
        </div>
      )}

      {playing && !hud.final && (
        <div className="world-chip">
          عالم {ar(hud.worldIndex + 1)} من {ar(hud.worldCount)}
        </div>
      )}

      {scenesOk && introShown && (
        <div className={'intro-scene' + (introOn ? '' : ' out')}>
          <img className="intro-ali" src={sceneUrl('ali-intro')} alt="" />
          <img className="intro-teacher" src={sceneUrl('teacher-intro')} alt="" />
        </div>
      )}

      {scenesOk && hud.catchT >= 0.6 && <div className="catch-dim" />}
      {catchCard && <img key={catchCard.img} className="catch-card" src={sceneUrl(catchCard.img)} alt="" />}
      {edgeOn && hud.bumpT >= 0.5 && hud.bumpT < 2.3 && (
        <div key={'e' + edgeIdx} className="bubble bubble-edge">{EDGE_LINES[edgeIdx % EDGE_LINES.length]}</div>
      )}

      {catchCard && hud.catchT >= 1.3 && hud.catchT < 3.1 && (
        <div key={'a' + lineIdx} className="bubble bubble-ali">{lines.ali}</div>
      )}
      {catchCard && hud.catchT >= 2.8 && (
        <div key={'t' + lineIdx} className="bubble bubble-teacher">{lines.teacher}</div>
      )}

      {gateToast && <div className="reward-toast gate-toast">{gateToast}</div>}

      {playing && (hud.doubleLeft > 0 || hud.shieldLeft > 0) && (
        <div className="effects">
          {hud.doubleLeft > 0 && <span>×٢ {ar(hud.doubleLeft)}</span>}
          {hud.shieldLeft > 0 && <span>🛡 {ar(hud.shieldLeft)}</span>}
        </div>
      )}

      {reward && <div className="reward-toast">{REWARD_TEXT[reward]}</div>}

      {hud.phase === 'countdown' && <div className="countdown">{ar(hud.countdown)}</div>}

      {hud.phase === 'ready' && (
        <div className="overlay ready">
          <h1>لعبة التاريخ</h1>
          <p>نموذج تجريبي لآلية الجري</p>
          <button disabled={hud.loading} onClick={() => gameRef.current?.start()}>
            {hud.loading ? 'جاري التحميل…' : 'ابدأ'}
          </button>
        </div>
      )}

      {(hud.phase === 'over' || hud.phase === 'complete') && (
        <div className="overlay">
          <h1>{hud.phase === 'over' ? 'انتهت المحاولات' : 'كسبت الجولة! 🎉'}</h1>
          <p>النقاط: {ar(hud.score)}</p>
          <button onClick={() => gameRef.current?.start()}>العب تاني</button>
        </div>
      )}

      {question && (
        <div className="quiz-backdrop">
          <div className="quiz-card">
            <div className="quiz-timer">{ar(Math.max(0, secondsLeft))} ثانية</div>
            <h2>{question.text}</h2>
            <div className="quiz-answers">
              {question.choices.map((c, i) => (
                <button key={c + i} onClick={() => answer(i === question.correct)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
