// تقدّم الطالب: الأسئلة اللي شافها، أعلى نقاط، والترتيب.
// ⚠ مؤقتًا محفوظة على الجهاز (localStorage) وزمايله في الترتيب أسماء وهمية، لحد ما نعمل قاعدة البيانات
// وتسجيل الطلاب؛ ساعتها نفس الدوال دي تتربط بالسيرفر برقم الموبايل.
import { ROUND_PLAN, UNIT, type Level, type Question } from './content/questions'
import { QUESTIONS } from './content/question-bank'

interface Saved {
  /** معرّفات الأسئلة اللي ظهرت للطالب في الدورة الحالية لكل مستوى */
  seen: Record<Level, string[]>
  best: number
  bestAt: number
  teaserSeen: boolean
}

const KEY = `hg.${UNIT.id}.v1`

function load(): Saved {
  const empty: Saved = { seen: { easy: [], medium: [], hard: [] }, best: 0, bestAt: 0, teaserSeen: false }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return empty
    const s = JSON.parse(raw) as Partial<Saved>
    return {
      seen: { easy: s.seen?.easy ?? [], medium: s.seen?.medium ?? [], hard: s.seen?.hard ?? [] },
      best: s.best ?? 0,
      bestAt: s.bestAt ?? 0,
      teaserSeen: s.teaserSeen ?? false,
    }
  } catch {
    return empty
  }
}

let saved = load()

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // التخزين ممتلئ أو ممنوع (تصفح خاص): نكمل من غير حفظ
  }
}

function shuffle<T>(a: T[]): T[] {
  const r = a.slice()
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

/**
 * أسئلة جولة جديدة بالترتيب (سهل ثم متوسط ثم صعب). السؤال اللي ظهر للطالب قبل كده ما يتكررش
 * لحد ما أسئلة مستواه كلها تخلص؛ ساعتها تبدأ دورة جديدة لهذا المستوى.
 */
export function pickRound(): Question[] {
  const round: Question[] = []
  for (const [level, count] of ROUND_PLAN) {
    const all = QUESTIONS.filter((q) => q.level === level)
    const seen = new Set(saved.seen[level])
    const fresh = shuffle(all.filter((q) => !seen.has(q.id)))
    let picked = fresh.slice(0, count)
    if (picked.length < count) {
      // البنك خلص: دورة جديدة؛ نكمّل من الباقي (بعيدًا عن اللي اخترناه دلوقتي)
      saved.seen[level] = []
      const ids = new Set(picked.map((q) => q.id))
      picked = picked.concat(shuffle(all.filter((q) => !ids.has(q.id))).slice(0, count - picked.length))
    }
    round.push(...picked)
  }
  persist()
  return round
}

/** يتسجل أول ما السؤال يظهر على الشاشة (حتى لو قفل الصفحة أو الوقت خلص) */
export function markSeen(q: Question): void {
  const list = saved.seen[q.level]
  if (!list.includes(q.id)) list.push(q.id)
  persist()
}

export function bestScore(): number {
  return saved.best
}

/** يسجل نتيجة جولة؛ يرجّع true لو دي أعلى نقاط للطالب */
export function recordScore(score: number): boolean {
  if (score <= saved.best) return false
  saved.best = score
  saved.bestAt = Date.now()
  persist()
  return true
}

export function teaserSeen(): boolean {
  return saved.teaserSeen
}
export function markTeaserSeen(): void {
  saved.teaserSeen = true
  persist()
}

// ---------- الديمو ----------
// الطالب لسه مسجّل ومشافش الديمو: بيتشال لما يخلّصه أو يتخطاه، فلو الصفحة اتقفلت في نصه يرجعله
const TUTORIAL_KEY = 'hg.tutorial.v1'
export function tutorialPending(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === 'pending'
  } catch {
    return false
  }
}
export function setTutorialPending(on: boolean): void {
  try {
    if (on) localStorage.setItem(TUTORIAL_KEY, 'pending')
    else localStorage.removeItem(TUTORIAL_KEY)
  } catch {
    // تصفح خاص: الديمو يفضل للجلسة دي بس
  }
}

// ---------- الترتيب ----------
export interface Entry {
  name: string
  score: number
  at: number
  me?: boolean
}

// زمايل وهميين لعرض شكل الترتيب فقط
const FAKE_NAMES = [
  'أحمد', 'سارة', 'عمر', 'منة', 'يوسف', 'ملك', 'محمد', 'نور', 'زياد', 'جنى', 'مريم', 'آدم', 'حبيبة',
  'كريم', 'فرح', 'مازن', 'روان', 'علي', 'سلمى', 'ياسين', 'رنا', 'حمزة', 'لجين', 'سيف', 'تسنيم', 'مصطفى',
  'هنا', 'عبدالله', 'شهد', 'إياد',
]
const FAKE_SCORES = [
  2860, 2795, 2740, 2610, 2580, 2470, 2400, 2335, 2260, 2200, 2140, 2085, 1990, 1925, 1880, 1790, 1720, 1650,
  1600, 1510, 1430, 1360, 1290, 1180, 1100, 980, 860, 740, 610, 450,
]
const WEEK_START = Date.UTC(2026, 11, 12)
const FAKES: Entry[] = FAKE_NAMES.map((name, i) => ({ name, score: FAKE_SCORES[i], at: WEEK_START + i * 3_600_000 }))

const order = (a: Entry, b: Entry): number => b.score - a.score || a.at - b.at

/** الترتيب الحالي: أعلى نقاط لكل طالب في جولة واحدة؛ عند التعادل الأسبق أعلى */
export function leaderboard(best = saved.best, bestAt = saved.bestAt): Entry[] {
  const list = FAKES.slice()
  if (best > 0) list.push({ name: 'أنت', score: best, at: bestAt, me: true })
  return list.sort(order)
}

/** ترتيب الطالب (يبدأ من 1)، أو 0 لو لسه ما لعبش */
export function myRank(best = saved.best, bestAt = saved.bestAt): number {
  const i = leaderboard(best, bestAt).findIndex((e) => e.me)
  return i + 1
}
