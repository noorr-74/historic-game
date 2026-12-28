import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { WebGLRenderer } from 'three'
import {
  FINISH_CARDS_AT,
  FIREWORKS_AT,
  Game,
  preloadHarbor,
  MAX_LIVES,
  QUESTION_COUNT,
  STAGES,
  type Hud,
  type RewardKind,
} from './game/Game'
import { noWebgl, openRenderer, refusalReason } from './game/graphics'
import { GRADE_CHOICE, UNITS, type Grade } from './content/grades'
import { WORLD_TEXT, worldOf, type WorldText } from './content/worlds'
import { ICONS, iconUrl, isIcon } from './content/icons'
import * as progress from './progress'
import * as backend from './backend'
import type { Account, BoardResult, RoundQuestion } from './backend'
import * as audio from './audio'
import { reloadIfNewer } from './update'
import { logError } from './errors'
import { Fireworks } from './ui/Fireworks'
import { NoGraphics } from './ui/crash'
import { CountUp } from './ui/CountUp'
import { GradePick } from './ui/GradePick'
import { Shop } from './ui/Shop'
import { Tutorial, TUTORIAL_QUESTION, tutorialAnswer } from './ui/Tutorial'

const REWARD_TEXT: Record<RewardKind, string> = {
  magnet: 'مغناطيس! العملات جاية لك',
  life: 'محاولة إضافية!',
  shield: 'درع حماية!',
}

const ANSWER_SECONDS = 30
// النقاط (100 للصح + لحد 50 على السرعة) بتتحسب على السيرفر: hg_answer في supabase/schema.sql
// مدة ظهور صح/غلط على الزرار قبل ما الجري يكمل
const FEEDBACK_MS = 750
// في الديمو أطول شوية عشان الطالب يلحق يقرا
const TUTORIAL_FEEDBACK_MS = 1500

// صور المشاهد (بخلفية شفافة): لقطة البداية، ولقطة الإمساك القريبة
const SCENE_FILES = ['teacher-intro', 'ali-intro']
const ROUND_FILES = ['win-teacher', 'win-ali', 'teaser-ali-eyes', 'magnet-pickup']
// لقطة الإمساك: أفضل صورة فقط (الوجهان كبيران وواضحان واليد على الياقة)، تبدأ لما يصل محمد علي للمستر
const CATCH_SEQ = [{ img: 'catch-close', from: 0.9, to: 99 }]
/** الطالب داس على سنته ولسه ما أكدش */
const peekGrade = (g: Grade): void => {
  if (worldOf(g) === 'harbor') preloadHarbor()
}
const sceneUrl = (name: string): string => `${import.meta.env.BASE_URL}assets/scenes/${name}.webp`
const roundUrl = (name: string): string => `${import.meta.env.BASE_URL}assets/round/${name}.webp`

// كل الأرقام في اللعبة بالإنجليزي (طلب المستخدم 17 ديسمبر)
const num = (n: number): string => n.toLocaleString('en-US')
// لوجو «المهيب» بالطربوش (أمر 017-ب من شات): فوق الشخصيات في البداية وفي صفحة الترتيب
const LOGO_URL = `${import.meta.env.BASE_URL}assets/logo-almohib.webp`
// صورة العملة الدهبي نفسها اللي في الشارع: إيموجي 🪙 بيطلع فضي على أندرويد
const COIN_URL = `${import.meta.env.BASE_URL}assets/cairo/coin.webp`

/** "سؤال واحد / سؤالين / 3 أسئلة / 11 سؤال" */
function questionsWord(n: number): string {
  if (n === 1) return 'سؤال واحد'
  if (n === 2) return 'سؤالين'
  if (n >= 3 && n <= 10) return `${num(n)} أسئلة`
  return `${num(n)} سؤال`
}
/** "ثانية واحدة / ثانيتين / 5 ثواني / 21 ثانية" */
function secondsWord(n: number): string {
  if (n <= 1) return 'ثانية واحدة'
  if (n === 2) return 'ثانيتين'
  if (n <= 10) return `${num(n)} ثواني`
  return `${num(n)} ثانية`
}

const INITIAL_HUD: Hud = {
  phase: 'ready', lives: MAX_LIVES, coins: 0, countdown: 3, magnetLeft: 0, shieldLeft: 0, loading: true,
  stage: 0, answered: 0, catchT: -1, bumpT: -1, finishT: -1, tutorial: null,
}

/** سؤال معروض: الاختيارات بترتيب ملخبط، و order[i] = رقم الاختيار i في ترتيبه الأصلي */
interface ShownQuestion {
  q: RoundQuestion
  index: number
  choices: string[]
  order: number[]
  shownAt: number
}
/** نتيجة سؤال في الجولة. chosen = null لو الوقت خلص */
interface Answer {
  q: RoundQuestion
  chosen: string | null
  /** الإجابة الصح (null لو النت فصل وما عرفناهاش) */
  right: string | null
  ok: boolean
  points: number
  seconds: number
}
interface Summary {
  won: boolean
  score: number
  correct: number
  answered: number
  marks: Array<'ok' | 'bad' | 'none'>
  avgSeconds: number
  coins: number
  rank: number
  rankBefore: number
  newBest: boolean
  mistakes: Answer[]
}
type Screen = 'none' | 'mistakes' | 'board' | 'teaser' | 'shop'

function shuffledChoices(q: RoundQuestion): { choices: string[]; order: number[] } {
  const idx = q.choices.map((_, i) => i)
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[idx[i], idx[j]] = [idx[j], idx[i]]
  }
  return { choices: idx.map((i) => q.choices[i]), order: idx }
}

/** النجوم والعنوان حسب الإجابات الصحيحة. لو اتمسك قبل القلعة: نجمتين بالكتير ومن غير "قفلت" */
function verdict(won: boolean, correct: number, unit: string): { stars: number; crown: boolean; title: string } {
  if (!won) return correct >= 12 ? { stars: 2, crown: false, title: 'قربت يا بطل' } : { stars: 1, crown: false, title: 'اتمسكت.. ارجع ذاكر' }
  if (correct >= QUESTION_COUNT) return { stars: 3, crown: true, title: 'أسطورة التاريخ' }
  if (correct >= 17) return { stars: 3, crown: false, title: `قفلت ${unit}` }
  if (correct >= 12) return { stars: 2, crown: false, title: 'قربت يا بطل' }
  return { stars: 1, crown: false, title: 'نجوت.. بس ارجع ذاكر' }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null)
  /** كارت الشاشة ما اتفتحش من الأول (null = تمام) */
  const [noGfx, setNoGfx] = useState<'wait' | 'help' | 'old' | null>(null)
  const gameRef = useRef<Game | null>(null)
  const [hud, setHud] = useState<Hud>(INITIAL_HUD)
  const [shown, setShown] = useState<ShownQuestion | null>(null)
  const [now, setNow] = useState(() => performance.now())
  const [feedback, setFeedback] = useState<{ pick: number | null; ok: boolean; points: number } | null>(null)
  const [reward, setReward] = useState<RewardKind | null>(null)
  const rewardTimer = useRef<number>(0)
  const [stageToast, setStageToast] = useState('')
  const [scenesOk, setScenesOk] = useState(false)
  const [introShown, setIntroShown] = useState(true)
  const [score, setScore] = useState(0)
  const [scorePop, setScorePop] = useState<{ key: number; points: number } | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [screen, setScreen] = useState<Screen>('none')
  const [acct, setAcct] = useState<Account | null>(() => backend.account())
  // عالم الطالب من سنته: القاهرة لتانية، وميناء الإسكندرية لتالتة
  const world = worldOf(acct?.grade)
  const text = WORLD_TEXT[world]
  useEffect(() => {
    gameRef.current?.setWorld(world)
  }, [world, hud.phase])
  // الطربوش والأثر على المستر حسب اللي الطالب لابسه من المحل
  const lookKey = JSON.stringify(acct?.equipped ?? {})
  useEffect(() => {
    const eq = JSON.parse(lookKey) as Account['equipped']
    gameRef.current?.setLook({ fez: eq.fez, trail: eq.trail })
  }, [lookKey, hud.loading])
  const [starting, setStarting] = useState(false)
  // طالب متسجل من قبل ما تالتة تنزل: يختار سنته مرة واحدة قبل ما يلعب
  const unit = UNITS[acct?.grade ?? 'bac2']
  const needGrade = GRADE_CHOICE && !!acct && !acct.gradeSet
  const [gradeBusy, setGradeBusy] = useState(false)
  const [gradeError, setGradeError] = useState('')
  const chooseGrade = (g: Grade): void => {
    setGradeBusy(true)
    setGradeError('')
    backend
      .setGrade(g)
      .then(setAcct, (e: unknown) => {
        console.warn('set grade failed', e)
        setGradeError('النت فاصل.. جرّب تاني')
      })
      .finally(() => setGradeBusy(false))
  }
  // اختيار/تغيير الأيقونة من شاشة البداية
  const [pickIcon, setPickIcon] = useState(false)
  // تحديث تلقائي: في شاشة البداية بس (مش وسط جولة ولا وهو بيكتب رقمه): أول ما يفتح، ولما يرجع للبداية،
  // ولما يرجع للصفحة من تطبيق تاني، وكل 10 دقايق لو سايبها مفتوحة
  const onStart = hud.phase === 'ready' && screen === 'none' && !pickIcon
  useEffect(() => {
    if (!onStart) return
    const check = () => {
      if (document.visibilityState !== 'visible') return
      if (document.activeElement instanceof HTMLInputElement) return
      void reloadIfNewer()
    }
    check()
    document.addEventListener('visibilitychange', check)
    const t = window.setInterval(check, 10 * 60 * 1000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.clearInterval(t)
    }
  }, [onStart])

  const [startError, setStartError] = useState('')
  // بعد شاشة التشويق نكمل للزرار اللي داسه
  const afterTeaser = useRef<(() => void) | null>(null)
  // أسئلة الجولة الحالية وإجاباتها (ref عشان callbacks اللعبة تشوف آخر قيمة)
  const roundRef = useRef<RoundQuestion[]>([])
  // الإجابة اتبعتت ومستنيين رد السيرفر
  const answeringRef = useRef(false)
  const answersRef = useRef<Answer[]>([])
  const scoreRef = useRef(0)
  // إحنا جوه الديمو (ref لنفس السبب): سؤاله ونقاطه ما بتروحش للسيرفر
  const tutorialRef = useRef(false)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    // نحمّل صور المشاهد؛ إن فشل شيء نبقى على المجسمات ثلاثية الأبعاد كما كانت
    let cancelled = false
    let sceneMode = true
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
        sceneMode = false
        gameRef.current?.setSceneMode(false)
      })
    const begin = (first: WebGLRenderer): void => {
      const game = new Game(mount, first, {
        onHud: setHud,
        onSound: (kind) => audio.play(kind),
        onGraphics: setGfx,
        onReward: (kind) => {
          audio.play('reward')
          setReward(kind)
          window.clearTimeout(rewardTimer.current)
          rewardTimer.current = window.setTimeout(() => setReward(null), 1800)
        },
        onQuestion: (index) => {
          const q = tutorialRef.current ? TUTORIAL_QUESTION : roundRef.current[index]
          if (!q) {
            // السيرفر رجّع أسئلة أقل من 20: نعدّيه، بدل ما الجري يفضل واقف مستني سؤال مش موجود
            logError(`question missing: ${index}`, 'App.onQuestion')
            gameRef.current?.answerQuestion(true)
            return
          }
          if (!tutorialRef.current) backend.show(index)
          audio.play('question')
          const { choices, order } = shuffledChoices(q)
          const t = performance.now()
          setNow(t)
          setFeedback(null)
          answeringRef.current = false
          setShown({ q, index, choices, order, shownAt: t })
        },
      }, worldOf(backend.account()?.grade))
      gameRef.current = game
      if (!sceneMode) game.setSceneMode(false)
      const eq = backend.account()?.equipped
      if (eq) game.setLook({ fez: eq.fez, trail: eq.trail })
      if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game
    }

    // المتصفح ساعات بيرفض يفتح كارت الشاشة (دقيقة أو اتنين بعد ما الصورة تقف، أو والذاكرة مليانة):
    // نفضل نحاول واللعبة تفتح لوحدها، بدل ما الصفحة تقع
    let timer = 0
    let waited = 0
    let logged = false
    const open = (): void => {
      const first = openRenderer()
      if (first) {
        if (logged) logError('webgl opened late', `${waited}s`)
        setNoGfx(null)
        begin(first)
        return
      }
      if (noWebgl()) {
        setNoGfx('old')
        logError('webgl unavailable', 'no webgl2')
        return
      }
      const step = waited < 3 ? 1 : 3
      if (!document.hidden) waited += step
      if (waited >= 9 && !logged) {
        logged = true
        logError('webgl unavailable', refusalReason())
      }
      setNoGfx(waited >= 9 ? 'help' : 'wait')
      timer = window.setTimeout(open, step * 1000)
    }
    open()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      gameRef.current?.dispose()
      gameRef.current = null
    }
  }, [])

  // نتأكد من الحساب ونجيب أعلى نقاط الأسبوع
  useEffect(() => {
    void backend.refreshAccount().then(setAcct)
  }, [])

  const startingRef = useRef(false)
  const startRound = useCallback(async () => {
    if (startingRef.current) return
    startingRef.current = true
    // الصوت لازم يتفتح من جوه ضغطة المستخدم
    audio.unlock()
    audio.play('click')
    setStartError('')
    setStarting(true)
    let qs: RoundQuestion[]
    try {
      // الأسئلة من السيرفر قبل العد
      qs = await backend.startRound()
    } catch (e) {
      console.warn('start round failed', e)
      const why = e instanceof backend.ServerError ? e.message : ''
      if (why === 'wrong_grade') setAcct(backend.account())
      if (why === 'no_account' && !(await backend.refreshAccount())) {
        // الحساب اتشال من السيرفر واللعبة مفتوحة: يرجع لشاشة الدخول
        setAcct(null)
        goHome()
      }
      setStartError(
        why === 'no_questions'
          ? 'أسئلة سنتك لسه بتتجهز'
          : why === 'wrong_grade'
            ? 'سنتك اتغيرت.. دوس ابدأ تاني'
            : why === 'no_account'
              ? 'سجّل رقمك تاني عشان تلعب'
              : 'النت فاصل.. اتأكد من النت وجرّب تاني',
      )
      window.setTimeout(() => setStartError(''), 4000)
      return
    } finally {
      startingRef.current = false
      setStarting(false)
    }
    // لو بدأ من شاشة الإيقاف: بتتقفل دلوقتي بس، عشان لو النت فاصل يفضل شايف "كمّل" مش صورة واقفة
    setPaused(false)
    setResumeIn(0)
    // العد 3-2-1 من غير موسيقى
    audio.stopMusic()
    tutorialRef.current = false
    roundRef.current = qs
    answersRef.current = []
    scoreRef.current = 0
    setScore(0)
    setSummary(null)
    setScreen('none')
    setShown(null)
    setFeedback(null)
    gameRef.current?.start()
  }, [])

  // ---------- السؤال ----------
  // الاختيار اللي داسه ومستني رد السيرفر (undefined = لسه ما اختارش)
  const [picked, setPicked] = useState<number | null | undefined>(undefined)
  const secondsUsed = shown ? (now - shown.shownAt) / 1000 : 0
  const secondsLeft = Math.max(0, Math.ceil(ANSWER_SECONDS - secondsUsed))

  const finishAnswer = useCallback(async (s: ShownQuestion, pick: number | null) => {
    if (answeringRef.current) return
    answeringRef.current = true
    setPicked(pick)
    const seconds = Math.min(ANSWER_SECONDS, (performance.now() - s.shownAt) / 1000)
    const choice = pick === null ? null : s.order[pick]
    const inTutorial = tutorialRef.current
    // الصح بيتحدد على السيرفر
    let res: backend.AnswerResult
    try {
      res = inTutorial ? tutorialAnswer(choice, seconds) : await backend.answer(s.index, choice)
    } catch (e) {
      console.warn('answer failed', e)
      res = { ok: false, correct: -1, points: 0 }
    }
    const { ok, points } = res
    const right = res.correct >= 0 ? s.q.choices[res.correct] : null
    if (!inTutorial) answersRef.current[s.index] = { q: s.q, chosen: pick === null ? null : s.choices[pick], right, ok, points, seconds }
    if (ok) {
      scoreRef.current += points
      setScore(scoreRef.current)
      setScorePop({ key: performance.now(), points })
    }
    audio.play(ok ? 'correct' : 'wrong')
    setFeedback({ pick, ok, points })
    window.setTimeout(() => {
      setShown(null)
      setFeedback(null)
      setPicked(undefined)
      gameRef.current?.answerQuestion(ok)
    }, inTutorial ? TUTORIAL_FEEDBACK_MS : FEEDBACK_MS)
  }, [])

  useEffect(() => {
    if (!shown || feedback) return
    const id = window.setInterval(() => setNow(performance.now()), 200)
    return () => window.clearInterval(id)
  }, [shown, feedback])

  useEffect(() => {
    if (shown && !feedback && secondsUsed >= ANSWER_SECONDS) void finishAnswer(shown, null)
  }, [shown, feedback, secondsUsed, finishAnswer])

  useEffect(() => {
    if (!scorePop) return
    const id = window.setTimeout(() => setScorePop(null), 1400)
    return () => window.clearTimeout(id)
  }, [scorePop])

  // صور الإمساك والفوز والتشويق: بتتحمّل في الخلفية بعد ما زرار ابدأ يفتح، عشان ما تزاحمش اللي الطالب شايفه
  useEffect(() => {
    if (hud.loading) return
    const img = new Image()
    img.src = sceneUrl('catch-close')
    img.decode().catch((e) => {
      console.warn('catch image failed, using the 3D scene', e)
      setScenesOk(false)
      gameRef.current?.setSceneMode(false)
    })
    for (const n of ROUND_FILES) new Image().src = roundUrl(n)
  }, [hud.loading])

  // ---------- مرحلة جديدة من اليوم ----------
  const prevStage = useRef(0)
  useEffect(() => {
    if (prevStage.current === hud.stage) return
    prevStage.current = hud.stage
    if (hud.phase === 'ready' || hud.phase === 'countdown' || hud.stage === 0) return
    const st = STAGES[hud.stage]
    audio.play('stage')
    setStageToast(`${st.icon} ${st.name}`)
    const id = window.setTimeout(() => setStageToast(''), 2200)
    return () => window.clearTimeout(id)
  }, [hud.stage, hud.phase])

  // ---------- الصوت: العد، والموسيقى مع الجري، والفوز ----------
  useEffect(() => {
    if (hud.phase === 'countdown' && hud.countdown > 0) audio.play('tick')
  }, [hud.phase, hud.countdown])
  // موسيقى شاشة البداية: بتشتغل مع أول لمسة في أي حتة
  useEffect(() => audio.menuMusic(), [])
  const prevPhase = useRef(hud.phase)
  useEffect(() => {
    const p = hud.phase
    const prev = prevPhase.current
    if (p === prev) return
    prevPhase.current = p
    if (p === 'running') {
      // بعد العد: صفارة، وبعدها تراك اللعب على طول
      if (prev === 'countdown') {
        audio.play('go')
        audio.startMusic(hud.stage, 0.45)
      } else audio.startMusic(hud.stage)
    }
    // مستوى الموسيقى لكل لحظة (الإمساك والألعاب النارية ليهم effects تحت)
    if (p === 'question') audio.musicLevel(0.35)
    else if (p === 'running') audio.musicLevel(1, prev === 'stumble' ? 0.6 : 0.15)
    else if (p === 'finish') audio.musicLevel(0.35, 0.3)
    else if (p === 'over' || p === 'complete') audio.musicLevel(0.35, 1.0)
    else if (p === 'ready') {
      audio.musicLevel(1)
      audio.menuMusic()
    }
  }, [hud.phase, hud.stage])
  // الموسيقى بتسرع شوية مع كل مرحلة (startMusic وهي شغالة بتغيّر السرعة بس)
  useEffect(() => {
    if (hud.phase === 'running' || hud.phase === 'question') audio.startMusic(hud.stage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud.stage])
  const [muted, setMutedState] = useState(() => audio.isMuted())
  const toggleMute = useCallback(() => {
    audio.unlock()
    audio.setMuted(!audio.isMuted())
    setMutedState(audio.isMuted())
  }, [])

  // ---------- الإيقاف المؤقت ----------
  // متاح وهو بيجري بس (مش وقت السؤال ولا العد ولا اللقطات). الرجوع بعدّ 3-2-1 عشان الطالب يلحق يركّز.
  const [paused, setPaused] = useState(false)
  const [resumeIn, setResumeIn] = useState(0)
  // الصورة وقفت (الموبايل سحب كارت الشاشة): اللعبة متجمدة لحد ما ترجع، وبعدها عدّ 3-2-1 لو كان بيجري
  const [gfx, setGfx] = useState<'lost' | 'back' | 'stuck'>('back')
  const resumeAfterGfx = useRef(false)
  // Layout: عشان شاشة الإيقاف ما تلمعش لحظة قبل العد
  useLayoutEffect(() => {
    if (gfx === 'lost') {
      const alreadyPaused = paused && resumeIn === 0
      if (hud.phase !== 'running' || hud.tutorial || alreadyPaused) return
      resumeAfterGfx.current = true
      gameRef.current?.setPaused(true)
      setPaused(true)
      setResumeIn(0)
      audio.musicLevel(0.15)
    } else if (gfx === 'back' && resumeAfterGfx.current) {
      resumeAfterGfx.current = false
      // لو هو برّه الصفحة دلوقتي: تفضل شاشة الإيقاف لحد ما يرجع ويدوس كمّل
      if (!document.hidden) setResumeIn(3)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gfx, hud.phase])
  const canPause = hud.phase === 'running' && !hud.tutorial && !paused && screen === 'none'
  const pause = useCallback(() => {
    gameRef.current?.setPaused(true)
    setPaused(true)
    setResumeIn(0)
    audio.musicLevel(0.15)
    audio.play('click')
  }, [])
  const resume = useCallback(() => {
    audio.play('click')
    setResumeIn(3)
  }, [])
  // الرجوع لصفحة البداية: الجولة اللي ما خلصتش ما بتتحسبش
  const goHome = useCallback(() => {
    audio.play('click')
    setPaused(false)
    setResumeIn(0)
    setShown(null)
    setFeedback(null)
    setSummary(null)
    setScreen('none')
    gameRef.current?.toMenu()
  }, [])

  // ---------- الديمو: أول ما الطالب الجديد يسجّل (أو من رابط آخره ?demo للتجربة) ----------
  const [worldDone, setWorldDone] = useState(0)
  const [tutorialDue, setTutorialDue] = useState(
    () => progress.tutorialPending() || new URLSearchParams(location.search).has('demo'),
  )
  useEffect(() => {
    if (!tutorialDue || !acct || needGrade || !onStart || hud.loading || starting) return
    // اختيار السنة ممكن يكون بدّل العالم في نفس اللحظة، وhud.loading هنا لسه القديمة: نسأل اللعبة نفسها.
    // ولما العالم يكمل هي اللي بتبلّغنا، فنعدّي من هنا تاني
    const game = gameRef.current
    if (!game) return
    if (!game.loaded) return game.whenLoaded(() => setWorldDone((n) => n + 1))
    setTutorialDue(false)
    tutorialRef.current = true
    scoreRef.current = 0
    setScore(0)
    setShown(null)
    setFeedback(null)
    gameRef.current?.startTutorial()
  }, [tutorialDue, acct, needGrade, onStart, hud.loading, starting, worldDone])
  const skipTutorial = useCallback(() => {
    progress.setTutorialPending(false)
    tutorialRef.current = false
    goHome()
  }, [goHome])
  // كارت النهاية: الموسيقى توطى زي كارت النتيجة، والديمو ما يرجعش تاني لو قفل الصفحة هنا
  const tutorialDone = hud.tutorial?.lesson === 'done'
  useEffect(() => {
    if (!tutorialDone) return
    progress.setTutorialPending(false)
    audio.play('correct')
    audio.musicLevel(0.35, 1.0)
  }, [tutorialDone])

  const restartFromPause = useCallback(() => {
    void startRound().then(() => {
      if (gameRef.current?.isPaused === false) audio.musicLevel(1)
    })
  }, [startRound])
  useEffect(() => {
    if (resumeIn <= 0) return
    audio.play('tick')
    const id = window.setTimeout(() => {
      if (resumeIn > 1) return setResumeIn(resumeIn - 1)
      setResumeIn(0)
      setPaused(false)
      gameRef.current?.setPaused(false)
      audio.musicLevel(1)
      audio.play('go')
    }, 1000)
    return () => window.clearTimeout(id)
  }, [resumeIn])
  // لو الطالب خرج من الصفحة (رسالة، تطبيق تاني) أو داس Esc: اللعبة توقف لوحدها
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && canPause) pause()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return
      if (canPause) pause()
      else if (paused && resumeIn === 0) resume()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('keydown', onKey)
    }
  }, [canPause, paused, resumeIn, pause, resume])

  // ---------- نهاية الجولة: نحسب الملخص ونسجل النقاط مرة واحدة ----------
  const ended = hud.phase === 'over' || hud.phase === 'complete'
  const finishingRef = useRef(false)
  useEffect(() => {
    if (!ended || summary || finishingRef.current) return
    finishingRef.current = true
    const answers = answersRef.current
    const won = hud.phase === 'complete'
    const answered = hud.answered
    const coins = hud.coins
    // النقاط والترتيب من السيرفر؛ لو النت فاصل نعرض اللي عندنا من غير ترتيب
    backend
      .finish(won, scoreRef.current, coins)
      .catch((e: unknown): backend.FinishResult => {
        console.warn('finish failed', e)
        // رفض من السيرفر (مش النت فاصل): ده خطأ لازم نعرفه
        if (e instanceof backend.ServerError) logError('finish rejected: ' + e.message, 'App.finish')
        return { score: scoreRef.current, best: acct?.best ?? 0, newBest: false, rank: 0, rankBefore: 0, coinsAdded: 0 }
      })
      .then((r) => {
        finishingRef.current = false
        setAcct(backend.account())
        const done = answers.filter(Boolean)
        const marks: Summary['marks'] = Array.from({ length: QUESTION_COUNT }, (_, i) => {
          const a = answers[i]
          return a ? (a.ok ? 'ok' : 'bad') : 'none'
        })
        setSummary({
          won,
          score: r.score,
          correct: done.filter((a) => a.ok).length,
          answered,
          marks,
          avgSeconds: done.length ? done.reduce((s, a) => s + a.seconds, 0) / done.length : 0,
          coins,
          rank: r.rank,
          rankBefore: r.rankBefore,
          newBest: r.newBest,
          mistakes: done.filter((a) => !a.ok),
        })
      })
  }, [ended, summary, hud.phase, hud.answered, hud.coins, acct])

  // أزرار الكارت: أول مرة بعد ما يوصل القلعة تظهر شاشة التشويق قبل ما يكمل
  const fromCard = useCallback(
    (action: () => void) => {
      // التشويق عن الوحدة التانية: لتانية بس
      if (summary?.won && acct?.grade !== 'sec3' && !progress.teaserSeen()) {
        afterTeaser.current = action
        setScreen('teaser')
        return
      }
      action()
    },
    [summary, acct?.grade],
  )
  const closeTeaser = useCallback(() => {
    progress.markTeaserSeen()
    const next = afterTeaser.current
    afterTeaser.current = null
    setScreen('none')
    next?.()
  }, [])

  // ---------- لقطات البداية والإمساك والتعثر ----------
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
    if (catching && !wasCatching.current) {
      setLineIdx(Math.floor(Math.random() * 2))
      // الموسيقى تسكت خالص، و"الواه" لوحدها؛ بترجع بالتدريج لما يرجع يجري
      audio.musicLevel(0, 0.08)
      audio.play('caught')
    }
    wasCatching.current = catching
  }, [catching])
  const lines = text.catch[lineIdx % text.catch.length]
  const [edgeIdx, setEdgeIdx] = useState(0)
  const edgeOn = hud.bumpT >= 0
  const wasEdge = useRef(false)
  useEffect(() => {
    if (edgeOn && !wasEdge.current) setEdgeIdx(Math.floor(Math.random() * 3))
    wasEdge.current = edgeOn
  }, [edgeOn])
  const catchCard = scenesOk && hud.catchT >= 0 ? CATCH_SEQ.find((s) => hud.catchT >= s.from && hud.catchT < s.to) : undefined

  // لقطة الوصول للقلعة: المستر يجري لوحده والشارع واقف، الألعاب النارية تبدأ وهو جاري، وبعدين صور الاحتفال
  // والحوار، والألعاب النارية تفضل ورا كارت الفوز
  const finishing = hud.phase === 'finish'
  const winScene = finishing && hud.finishT >= FINISH_CARDS_AT
  const winT = hud.finishT - FINISH_CARDS_AT
  const fireworksOn = (finishing && hud.finishT >= FIREWORKS_AT) || (hud.phase === 'complete' && !!summary?.won)
  // مع أول ألعاب نارية: الموسيقى تسكت ونغمة الفوز لوحدها (وبعدين ترجع واطية مع كارت النتيجة)
  const fireworksStart = finishing && hud.finishT >= FIREWORKS_AT
  useEffect(() => {
    if (!fireworksStart) return
    audio.musicLevel(0, 0.1)
    audio.play('win')
  }, [fireworksStart])

  // الـHUD يختفي في لقطة الوصول كلها
  const playing = hud.phase !== 'ready' && hud.phase !== 'over' && hud.phase !== 'complete' && !finishing
  const showCard = ended && summary !== null && screen === 'none'

  return (
    <div className="stage">
      <div className="viewport" ref={mountRef} />

      {playing && (
        <div className={'hud' + (hud.tutorial ? ' in-tut' : '')}>
          <div className="hud-item hud-lives">
            {Array.from({ length: Math.max(MAX_LIVES, hud.lives) }, (_, i) => (
              <span key={i} className={i < hud.lives ? '' : 'lost'}>
                ❤️
              </span>
            ))}
          </div>
          <div className="hud-item hud-score">
            Score {num(score)}
            {scorePop && <span key={scorePop.key} className="score-pop">+{num(scorePop.points)}</span>}
          </div>
          <div className="hud-item hud-coins">
            <img className="coin-ico" src={COIN_URL} alt="" draggable={false} /> {num(hud.coins)}
          </div>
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
      {edgeOn && !hud.tutorial && hud.bumpT >= 0.5 && hud.bumpT < 2.3 && (
        <div key={'e' + edgeIdx} className="bubble bubble-edge">{text.edge[edgeIdx % text.edge.length]}</div>
      )}

      {catchCard && hud.catchT >= 1.3 && hud.catchT < 3.1 && (
        <div key={'a' + lineIdx} className="bubble bubble-ali">{lines.ali}</div>
      )}
      {catchCard && hud.catchT >= 2.8 && (
        <div key={'t' + lineIdx} className="bubble bubble-teacher">{lines.teacher}</div>
      )}

      {(fireworksOn || winScene) && (
        <div className={'win-scene' + (winScene ? ' dim' : '')}>
          <Fireworks />
          {winScene && (
            <>
              <div className="win-title">{text.won}</div>
              <img className="win-ali" src={roundUrl('win-ali')} alt="" />
              <img className="win-teacher" src={roundUrl('win-teacher')} alt="" />
              {winT >= 0.7 && winT < 2.9 && <div className="bubble bubble-win-ali">استنى.. نفسي اتقطع..</div>}
              {winT >= 2.6 && <div className="bubble bubble-win-teacher">المرة الجاية ذاكر يا باشا</div>}
            </>
          )}
        </div>
      )}

      {stageToast && playing && <div className="reward-toast stage-toast">{stageToast}</div>}

      {playing && (hud.magnetLeft > 0 || hud.shieldLeft > 0) && (
        <div className="effects">
          {hud.magnetLeft > 0 && (
            <span>
              <img src={roundUrl('magnet-pickup')} alt="" /> {num(hud.magnetLeft)}
            </span>
          )}
          {hud.shieldLeft > 0 && <span>🛡 {num(hud.shieldLeft)}</span>}
        </div>
      )}

      {reward && playing && !hud.tutorial && (
        <div className="reward-toast">
          {reward === 'magnet' && <img src={roundUrl('magnet-pickup')} alt="" />}
          {REWARD_TEXT[reward]}
        </div>
      )}

      {hud.phase === 'countdown' && <div className="countdown">{num(hud.countdown)}</div>}

      {hud.phase === 'ready' && screen === 'none' && (
        <div className="overlay ready">
          <img className="logo-top" src={LOGO_URL} alt="المهيب" draggable={false} />
          <h1 className="game-title">العب مع المهيب</h1>
          {(!GRADE_CHOICE || (acct && !needGrade)) && (
            <p className="unit-line">
              {unit.grade} • {unit.name}: {unit.title}
            </p>
          )}
          {acct ? (
            <>
              <p className="hello-line">
                <button className="avatar-btn" aria-label="غيّر شخصيتك" onClick={() => setPickIcon(true)}>
                  <Avatar name={acct.name} icon={acct.icon} frame={acct.equipped.frame} size={42} />
                </button>
                أهلًا يا {acct.name}
                <span className="hello-wallet">
                  <img className="coin-ico" src={COIN_URL} alt="" draggable={false} />
                  {num(acct.coins)}
                </span>
                <button
                  className="link-btn"
                  onClick={() => {
                    backend.logout()
                    setAcct(null)
                    progress.setTutorialPending(false)
                    setTutorialDue(false)
                  }}
                >
                  مش أنت؟
                </button>
              </p>
              {needGrade ? (
                <GradePick busy={gradeBusy} error={gradeError} onSelect={peekGrade} onPick={chooseGrade} />
              ) : (
                <>
                  {acct.best > 0 && <p className="best-line">أحسن نقاط ليك الأسبوع ده: {num(acct.best)}</p>}
                  <div className="start-buttons">
                    <button disabled={hud.loading || starting} onClick={() => void startRound()}>
                      {hud.loading ? 'جاري التحميل…' : starting ? 'بنجهّز الأسئلة…' : 'ابدأ'}
                    </button>
                    <button className="secondary" onClick={() => setScreen('board')}>
                      🏆 الترتيب
                    </button>
                    <button className="secondary" onClick={() => setScreen('shop')}>
                      🛒 المحل
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            <Login
              onDone={(a, isNew) => {
                if (isNew) {
                  progress.setTutorialPending(true)
                  setTutorialDue(true)
                }
                setAcct(a)
              }}
            />
          )}
          <p className="credits" dir="ltr">
            Developed by <b>Noorr</b> || <b>Belal</b>
          </p>
        </div>
      )}

      {showCard && summary && (
        <ResultCard
          s={summary}
          text={text}
          onAgain={() => fromCard(() => void startRound())}
          onMistakes={() => fromCard(() => setScreen('mistakes'))}
          onBoard={() => fromCard(() => setScreen('board'))}
          onHome={() => fromCard(goHome)}
        />
      )}

      {screen === 'mistakes' && summary && <Mistakes s={summary} onBack={() => setScreen('none')} />}
      {screen === 'board' && <Board onBack={() => setScreen('none')} />}
      {screen === 'shop' && acct && <Shop acct={acct} onBack={() => setScreen('none')} onChange={setAcct} />}
      {screen === 'teaser' && <Teaser onDone={closeTeaser} />}
      {startError && <div className="net-toast">{startError}</div>}
      {pickIcon && acct && hud.phase === 'ready' && (
        <div className="overlay icon-modal" onPointerDown={(e) => e.stopPropagation()}>
          <h2>اختار شخصيتك</h2>
          <IconPicker
            value={acct.icon}
            onPick={(id) => {
              setPickIcon(false)
              setAcct({ ...acct, icon: id })
              backend.setIcon(id).then(setAcct, (e: unknown) => console.warn('set icon failed', e))
            }}
          />
          <button className="secondary" onClick={() => setPickIcon(false)}>
            رجوع
          </button>
        </div>
      )}

      {canPause && (
        <button
          className="pause-btn"
          aria-label="إيقاف مؤقت"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={pause}
        >
          ⏸
        </button>
      )}

      {noGfx && <NoGraphics state={noGfx} />}
      {gfx !== 'back' && (playing || finishing) && !shown && (
        <div className="overlay pause-screen" onPointerDown={(e) => e.stopPropagation()}>
          {gfx === 'lost' ? (
            <>
              <h2>ثانية واحدة..</h2>
              <p>بنرجّع الصورة، وهتكمّل من مكانك</p>
            </>
          ) : (
            <>
              <h2>موبايلك مشغول شوية</h2>
              <p>سيب اللعبة مفتوحة واقفل التطبيقات التانية. ممكن ياخد دقيقة أو اتنين، ولما الصورة ترجع هتكمّل من مكانك.</p>
              <button className="secondary" onClick={() => location.reload()}>افتح اللعبة من الأول</button>
            </>
          )}
        </div>
      )}
      {paused && resumeIn === 0 && gfx === 'back' && (
        <div className="overlay pause-screen" onPointerDown={(e) => e.stopPropagation()}>
          <h2>⏸ اللعبة واقفة</h2>
          <div className="pause-info">
            <div>📝 حلّيت {num(hud.answered)} من {num(QUESTION_COUNT)}</div>
            <div>⭐ النقاط {num(score)}</div>
          </div>
          <button className="pause-resume" disabled={starting} onClick={resume}>▶ كمّل</button>
          <button className="secondary" disabled={starting} onClick={restartFromPause}>{starting ? 'بنجهّز الأسئلة…' : '↺ ابدأ من الأول'}</button>
          <button className="secondary" disabled={starting} onClick={goHome}>🏠 الصفحة الرئيسية</button>
        </div>
      )}
      {resumeIn > 0 && <div className="countdown">{num(resumeIn)}</div>}

      {screen === 'none' && (
        <button
          className="mute-btn"
          aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={toggleMute}
        >
          {muted ? '🔇' : '🔊'}
        </button>
      )}

      {shown && (
        <div className="quiz-backdrop">
          <div className="quiz-card">
            {hud.tutorial && <div className="quiz-demo">سؤال تجربة</div>}
            <div className="quiz-timer">{feedback ? '⏱' : `${num(secondsLeft)} ثانية`}</div>
            <h2>{shown.q.text}</h2>
            <div className="quiz-answers">
              {shown.choices.map((c, i) => {
                let cls = ''
                if (feedback && feedback.pick === i) cls = feedback.ok ? 'right' : 'wrong'
                else if (!feedback && picked === i) cls = 'waiting'
                return (
                  <button
                    key={c + i}
                    className={cls}
                    disabled={!!feedback || picked !== undefined}
                    onClick={() => void finishAnswer(shown, i)}
                  >
                    {c}
                  </button>
                )
              })}
            </div>
            {hud.tutorial && !feedback && <div className="quiz-note">كل ما تجاوب أسرع، نقاطك تزيد</div>}
            {feedback && (
              <div className={'quiz-verdict ' + (feedback.ok ? 'right' : 'wrong')}>
                {feedback.ok ? `صح! +${num(feedback.points)}` : feedback.pick === null ? 'الوقت خلص' : 'غلط'}
                {hud.tutorial && !feedback.ok && <small>مفيش نقاط، بس مش هتخسر محاولة</small>}
              </div>
            )}
          </div>
        </div>
      )}

      {hud.tutorial && (
        <Tutorial
          t={hud.tutorial}
          name={acct?.name ?? ''}
          demo={text.demo}
          quiz={!!shown}
          starting={starting}
          onSkip={skipTutorial}
          onPlay={() => void startRound()}
        />
      )}
    </div>
  )
}

// ---------- كارت النتيجة ----------
function ResultCard(props: { s: Summary; text: WorldText; onAgain(): void; onMistakes(): void; onBoard(): void; onHome(): void }) {
  const { s } = props
  const v = verdict(s.won, s.correct, UNITS[backend.account()?.grade ?? 'bac2'].name)
  const remaining = QUESTION_COUNT - s.answered
  const climbed = s.rankBefore > 0 && s.rank < s.rankBefore ? s.rankBefore - s.rank : 0
  return (
    <div className="card-backdrop">
      <div className="result-card">
        {s.newBest && <div className="new-best">🔥 رقم جديد!</div>}
        {v.crown && <div className="crown">👑</div>}
        <div className="stars">
          {[0, 1, 2].map((i) => (
            <span key={i} className={i < v.stars ? 'on' : 'off'} style={{ animationDelay: `${0.15 + i * 0.18}s` }}>
              ★
            </span>
          ))}
        </div>
        <h2>{v.title}</h2>
        <div className="big-score">
          <CountUp to={s.score} format={num} />
        </div>
        <div className="score-label">نقطة</div>
        <div className="correct-line">
          جاوبت {num(s.correct)} من {num(QUESTION_COUNT)}
        </div>
        <div className="marks">
          {s.marks.map((m, i) => (
            <span key={i} className={'mark ' + m}>
              {m === 'ok' ? '✓' : m === 'bad' ? '✕' : ''}
            </span>
          ))}
        </div>
        {!s.won && remaining > 0 && <div className="castle-left">🏰 فاضلك {questionsWord(remaining)} {props.text.left}</div>}
        <div className="stats">
          {s.answered > 0 && <div>⏱ متوسط إجابتك {secondsWord(Math.round(s.avgSeconds))}</div>}
          <div>
            <img className="coin-ico" src={COIN_URL} alt="" draggable={false} /> {num(s.coins)} عملة اتحطت في محفظتك
          </div>
          {s.rank > 0 && (
            <div>
              🏆 ترتيبك {num(s.rank)}
              {climbed > 0 && <span className="climb"> (طلعت {num(climbed)})</span>}
            </div>
          )}
        </div>
        <button className="primary" onClick={props.onAgain}>
          العب تاني
        </button>
        <div className="card-row">
          <button onClick={props.onMistakes}>غلطاتك</button>
          <button onClick={props.onBoard}>الترتيب</button>
        </div>
        <button className="home-btn" onClick={props.onHome}>
          🏠 الصفحة الرئيسية
        </button>
        <div className="coming-soon">{props.text.soon}</div>
      </div>
    </div>
  )
}

// ---------- غلطاتك ----------
function Mistakes(props: { s: Summary; onBack(): void }) {
  const { s } = props
  return (
    <div className="page">
      <div className="page-head">
        <button className="back" onClick={props.onBack}>
          رجوع
        </button>
        <h2>غلطاتك</h2>
      </div>
      <div className="page-body">
        {s.mistakes.length === 0 ? (
          <div className="empty">{s.answered > 0 ? 'ولا غلطة! 👏' : 'ملحقتش توصل لأي سؤال المرة دي'}</div>
        ) : (
          s.mistakes.map((m) => {
            const right = m.right
            return (
              <div key={m.q.id} className="mistake">
                <div className="mq">{m.q.text}</div>
                <div className="mine">{m.chosen === null ? '⏱ الوقت خلص' : `✕ إجابتك: ${m.chosen}`}</div>
                {right !== null && <div className="right">✓ الصح: {right}</div>}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

// ---------- الترتيب ----------
const AVATAR_COLORS = ['#7a1f3d', '#1d4f57', '#b5651d', '#4a5d23', '#5b3a87', '#2f6690']
function Avatar(props: { name: string; icon?: string | null; frame?: string | null; size?: number }) {
  const c = AVATAR_COLORS[[...props.name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR_COLORS.length]
  const size = props.size ?? 34
  const pic = isIcon(props.icon) ? (
    <img className="avatar avatar-img" src={iconUrl(props.icon)} alt="" style={{ width: size, height: size }} />
  ) : (
    <span className="avatar" style={{ background: c, width: size, height: size, fontSize: size * 0.48 }}>
      {[...props.name][0]}
    </span>
  )
  // إطار من المحل (بيظهر لكل الطلبة في الترتيب)
  if (props.frame && /^frame-[a-z]+$/.test(props.frame)) {
    // فتحة الإطار 74% من الصورة، فالإطار أكبر من الصورة بحوالي 36%
    const box = Math.round(size * 1.36)
    return (
      <span className="av-frame" style={{ width: box, height: box }}>
        {pic}
        <img className="av-frame-img" src={`${import.meta.env.BASE_URL}assets/shop/${props.frame}.webp`} alt="" draggable={false} />
      </span>
    )
  }
  return pic
}

function Board(props: { onBack(): void }) {
  const [data, setData] = useState<BoardResult | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    backend
      .board()
      .then((d) => live && setData(d))
      .catch((e: unknown) => {
        console.warn('board failed', e)
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [])
  const list = data?.top ?? []
  const podium = [list[1], list[0], list[2]]
  const rest = list.slice(3, 13)
  return (
    <div className="page board">
      <div className="page-head">
        <button className="back" onClick={props.onBack}>
          رجوع
        </button>
        <h2>ترتيب الأسبوع</h2>
      </div>
      <div className="board-sub">{UNITS[backend.account()?.grade ?? 'bac2'].grade}</div>
      <div className="page-body">
        <img className="board-logo" src={LOGO_URL} alt="المهيب" draggable={false} />
        {!data ? (
          <div className="empty">{failed ? 'النت فاصل.. ارجع وجرّب تاني' : 'جاري التحميل…'}</div>
        ) : list.length === 0 ? (
          <div className="empty">لسه محدش لعب الأسبوع ده.. كن الأول!</div>
        ) : (
          <>
            <div className="honor-title">مرتبة الشرف</div>
            <div className="podium">
              {podium.map((e, i) =>
                e ? (
                  <div key={e.name + i} className={'pod pod-' + (i === 1 ? 1 : i === 0 ? 2 : 3) + (e.me ? ' me' : '')}>
                    <div className="medal">{i === 1 ? '🥇' : i === 0 ? '🥈' : '🥉'}</div>
                    <Avatar name={e.name} icon={e.icon} frame={e.frame} size={i === 1 ? 54 : 44} />
                    <div className="pname">{e.name}</div>
                    <div className="pscore">{num(e.score)}</div>
                    <div className="block" />
                  </div>
                ) : (
                  <div key={'empty' + i} className="pod" />
                ),
              )}
            </div>
            <div className="rows">
              {rest.map((e, i) => (
                <div key={e.name + i} className={'row' + (e.me ? ' me' : '')}>
                  <span className="rk">{num(i + 4)}</span>
                  <Avatar name={e.name} icon={e.icon} frame={e.frame} />
                  <span className="nm">{e.name}</span>
                  <span className="sc">{num(e.score)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {data && (
        <div className="my-rank">
          {data.me ? (
            <>
              <span className="rk">{num(data.me.rank)}</span>
              <Avatar
                name={backend.account()?.name ?? 'أنت'}
                icon={backend.account()?.icon}
                frame={backend.account()?.equipped.frame}
              />
              <span className="nm">ترتيبك</span>
              <span className="sc">{num(data.me.score)}</span>
            </>
          ) : (
            <span className="nm">لسه ملعبتش الأسبوع ده.. العب وادخل الترتيب</span>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- الدخول ----------
// برقم الموبايل بس. لو الرقم جديد نسأله عن اسمه (اللي هيظهر في الترتيب).
function Login(props: { onDone(a: Account, isNew: boolean): void }) {
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<string | null>(null)
  const [step, setStep] = useState<'phone' | 'grade' | 'name'>('phone')
  const [grade, setGrade] = useState<Grade | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const p = backend.normalizePhone(phone)

  const submitPhone = async (): Promise<void> => {
    if (!backend.phoneOk(p)) return setError('اكتب رقم موبايلك صح (11 رقم يبدأ بـ 01)')
    setError('')
    setBusy(true)
    try {
      const a = await backend.login(p)
      if (a) props.onDone(a, false)
      else setStep(GRADE_CHOICE ? 'grade' : 'name')
    } catch (e) {
      console.warn('login failed', e)
      setError('النت فاصل.. جرّب تاني')
    } finally {
      setBusy(false)
    }
  }
  const submitName = async (): Promise<void> => {
    const n = name.trim()
    if (n.length < 2 || n.length > 20) return setError('الاسم من 2 لـ 20 حرف')
    if (!icon) return setError('اختار شخصيتك')
    setError('')
    setBusy(true)
    try {
      props.onDone(await backend.register(p, n, icon, grade), true)
    } catch (e) {
      console.warn('register failed', e)
      setError('النت فاصل.. جرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'grade')
    return (
      <GradePick
        onSelect={peekGrade}
        onPick={(g) => {
          setGrade(g)
          setStep('name')
        }}
      />
    )
  return (
    <form
      className="login"
      onSubmit={(e) => {
        e.preventDefault()
        void (step === 'phone' ? submitPhone() : submitName())
      }}
    >
      {step === 'phone' ? (
        <>
          <label htmlFor="phone">ادخل برقم موبايلك</label>
          <input
            id="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            dir="ltr"
            placeholder="01xxxxxxxxx"
            maxLength={16}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <p className="login-note">رقمك إنت مش رقم ولي الأمر. مش هيظهر لحد.</p>
        </>
      ) : (
        <>
          <label htmlFor="name">أول مرة تلعب! اسمك إيه؟</label>
          <input
            id="name"
            type="text"
            autoComplete="given-name"
            placeholder="الاسم اللي هيظهر في الترتيب"
            maxLength={20}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="pick-label">اختار شخصيتك</div>
          <IconPicker
            value={icon}
            onPick={(id) => {
              setIcon(id)
              setError('')
            }}
          />
          <button type="button" className="link-btn" onClick={() => setStep('phone')}>
            غيّر الرقم (<span dir="ltr">{p}</span>)
          </button>
        </>
      )}
      {error && <p className="form-error">{error}</p>}
      <button type="submit" disabled={busy}>
        {busy ? 'لحظة…' : step === 'phone' ? 'دخول' : 'يلا نلعب'}
      </button>
    </form>
  )
}

// شبكة أيقونات الشخصيات التاريخية
function IconPicker(props: { value: string | null; onPick(id: string): void }) {
  const picked = ICONS.find((i) => i.id === props.value)
  return (
    <div className="icon-picker">
      <div className="icon-grid">
        {ICONS.map((i) => (
          <button
            type="button"
            key={i.id}
            className={'icon-opt' + (i.id === props.value ? ' on' : '')}
            aria-label={i.name}
            onClick={() => props.onPick(i.id)}
          >
            <img src={iconUrl(i.id)} alt="" />
          </button>
        ))}
      </div>
      <div className="icon-name">{picked ? picked.name : '\u00a0'}</div>
    </div>
  )
}

// ---------- التشويق للوحدة التانية ----------
function Teaser(props: { onDone(): void }) {
  const [canClose, setCanClose] = useState(false)
  // App بيتعاد رسمه كتير؛ نمسك آخر onDone في ref عشان المؤقتات ما تتعادش
  const done = useRef(props.onDone)
  done.current = props.onDone
  useEffect(() => {
    const a = window.setTimeout(() => setCanClose(true), 1800)
    const b = window.setTimeout(() => done.current(), 7000)
    return () => {
      window.clearTimeout(a)
      window.clearTimeout(b)
    }
  }, [])
  return (
    <div className="teaser" onClick={() => canClose && done.current()}>
      <img src={roundUrl('teaser-ali-eyes')} alt="" />
      <div className="teaser-text">
        <p>فاكر إنك خلصت؟</p>
        <p>استناني في الوحدة التانية..</p>
      </div>
      <div className="teaser-soon">🔒 يوم السبت</div>
      {canClose && <div className="teaser-tap">اضغط للمتابعة</div>}
    </div>
  )
}
