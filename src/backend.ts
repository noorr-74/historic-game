// الربط بقاعدة البيانات (Supabase). كل حاجة بتعدي من دوال hg_* على السيرفر (supabase/schema.sql):
// الإجابة الصح ما بتنزلش على الموبايل قبل ما الطالب يجاوب، والنقاط ووقت الإجابة بيتحسبوا على السيرفر.
// لو مفيش إعدادات للسيرفر (VITE_SUPABASE_URL) اللعبة بتشتغل محليًا على الجهاز زي الأول (للتجربة بس).
import type { Level } from './content/questions'
import { toGrade, UNITS, type Grade } from './content/grades'
import { QUESTIONS } from './content/question-bank'
import * as progress from './progress'
import { logError } from './errors'
import { shopItem, type Equipped, type Slot } from './content/shop'

export interface Account {
  name: string
  icon: string | null
  grade: Grade
  /** false = لسه ما اختارش سنته، ولازم يتسأل */
  gradeSet: boolean
  /** أعلى نقاط الأسبوع ده */
  best: number
  /** المحفظة: العملات المتجمعة من كل الجولات */
  coins: number
  owned: string[]
  equipped: Equipped
}
export interface RoundQuestion {
  id: string
  text: string
  choices: string[]
  level: Level
}
export interface AnswerResult {
  ok: boolean
  /** رقم الإجابة الصح في الترتيب الأصلي (-1 لو النت فصل) */
  correct: number
  points: number
}
export interface FinishResult {
  score: number
  best: number
  newBest: boolean
  rank: number
  rankBefore: number
  /** العملات اللي اتضافت للمحفظة من الجولة دي */
  coinsAdded: number
}
export interface BoardEntry {
  name: string
  icon: string | null
  frame?: string | null
  score: number
  me: boolean
}
export interface BoardResult {
  top: BoardEntry[]
  me: { rank: number; score: number } | null
}

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const online = !!(URL_ && KEY_)

const ACCOUNT_KEY = 'hg.account.v1'
interface Stored extends Account {
  token: string
}

// ---------- رقم الموبايل ----------
/** أرقام عربي/فارسي → إنجليزي، ومن غير مسافات أو +20 */
export function normalizePhone(raw: string): string {
  let d = raw
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '')
  if (d.startsWith('0020')) d = d.slice(4)
  else if (d.startsWith('20') && d.length === 12) d = d.slice(2)
  if (d.length === 10 && d.startsWith('1')) d = '0' + d
  return d
}
export const phoneOk = (p: string): boolean => /^01[0125]\d{8}$/.test(p)

// ---------- الاتصال ----------
export class ServerError extends Error {}
/** ردود رفض عادية (اللعبة بتتصرف فيها)، ورفض hg_finish بيتسجل من App. أي رفض تاني عطل لازم نعرفه */
const EXPECTED = /^(no_account|wrong_grade|not_enough|bad_phone|bad_name)$/

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  let lastErr: unknown
  // كل الدوال آمنة لو اتبعتت مرتين، فبنعيد المحاولة لو النت قطع
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctl = new AbortController()
    const timer = window.setTimeout(() => ctl.abort(), 9000)
    try {
      const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: KEY_!, Authorization: `Bearer ${KEY_}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        signal: ctl.signal,
      })
      const body = await res.text()
      if (!res.ok) {
        let msg = body
        try {
          msg = (JSON.parse(body) as { message?: string }).message ?? body
        } catch {
          // نسيبها نص
        }
        // السيرفر مشغول أو واقع لحظة: زي قطع النت، نعيد المحاولة
        if (res.status >= 500 || res.status === 429) throw new Error(`server busy: ${fn} ${res.status}`)
        if (fn !== 'hg_finish' && !EXPECTED.test(msg)) logError(`server rejected: ${fn} ${msg.slice(0, 160)}`, 'backend.rpc')
        throw new ServerError(msg)
      }
      return (body ? JSON.parse(body) : null) as T
    } catch (e) {
      // غلطة من السيرفر نفسه (مش النت): ما نعيدش
      if (e instanceof ServerError) throw e
      lastErr = e
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)))
    } finally {
      window.clearTimeout(timer)
    }
  }
  if (lastErr instanceof Error && lastErr.message.startsWith('server busy')) logError(lastErr.message, 'backend.rpc')
  throw lastErr
}

// ---------- الحساب ----------
function loadStored(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as Stored | null
    if (!s || !s.token || !s.name) return null
    // حساب التجربة المحلية ما ينفعش مع السيرفر
    return online === (s.token !== 'local') ? s : null
  } catch {
    return null
  }
}
let stored = loadStored()
function save(s: Stored | null): void {
  stored = s
  try {
    if (s) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(s))
    else localStorage.removeItem(ACCOUNT_KEY)
  } catch {
    // تصفح خاص: نكمل من غير حفظ
  }
}
const pub = (s: Stored): Account => ({
  name: s.name,
  icon: s.icon,
  grade: toGrade(s.grade),
  // حساب محفوظ من نسخة قديمة: نستنى رد السيرفر قبل ما نسأله
  gradeSet: s.gradeSet ?? true,
  best: s.best,
  coins: s.coins ?? 0,
  owned: s.owned ?? [],
  equipped: s.equipped ?? {},
})
interface AccountRow {
  token: string
  name: string
  icon: string | null
  grade?: string
  grade_set?: boolean
  best: number
  coins?: number
  owned?: string[]
  equipped?: Equipped
}
function fromRow(r: AccountRow): Stored {
  return {
    token: r.token,
    name: r.name,
    icon: r.icon,
    grade: toGrade(r.grade),
    gradeSet: r.grade_set ?? true,
    best: r.best ?? 0,
    coins: r.coins ?? 0,
    owned: r.owned ?? [],
    equipped: r.equipped ?? {},
  }
}

export function account(): Account | null {
  return stored ? pub(stored) : null
}

/** يتأكد من الحساب ويجيب أعلى نقاط الأسبوع (الأسبوع الجديد بيبدأ من صفر) */
export async function refreshAccount(): Promise<Account | null> {
  if (!stored) return null
  if (!online) return pub(stored)
  try {
    const r = await rpc<AccountRow | null>('hg_me', { p_token: stored.token })
    if (!r) {
      save(null)
      return null
    }
    save(fromRow(r))
  } catch {
    // من غير نت: نكمل باللي محفوظ
  }
  return stored ? pub(stored) : null
}

/** null = الرقم ده مش متسجل لسه */
export async function login(phone: string): Promise<Account | null> {
  if (!online) {
    const local = localStorage.getItem('hg.local.name')
    if (!local) return null
    const g = localStorage.getItem('hg.local.grade')
    save({
      ...localWallet(),
      token: 'local',
      name: local,
      icon: localStorage.getItem('hg.local.icon'),
      grade: toGrade(g),
      gradeSet: g !== null,
      best: localBest(toGrade(g)),
    })
    return account()
  }
  const r = await rpc<AccountRow | null>('hg_login', { p_phone: phone })
  if (!r) return null
  save(fromRow(r))
  return account()
}

/** grade = null لو اختيار السنة لسه مقفول */
export async function register(phone: string, name: string, icon: string, grade: Grade | null): Promise<Account> {
  if (!online) {
    localStorage.setItem('hg.local.name', name.trim())
    localStorage.setItem('hg.local.icon', icon)
    if (grade) localStorage.setItem('hg.local.grade', grade)
    save({
      ...localWallet(),
      token: 'local',
      name: name.trim(),
      icon,
      grade: toGrade(grade),
      gradeSet: grade !== null,
      best: localBest(toGrade(grade)),
    })
    return account()!
  }
  const r = await rpc<AccountRow>('hg_register', {
    p_phone: phone,
    p_name: name.trim(),
    p_icon: icon,
    // من غيرها الطلب شغال مع قاعدة البيانات القديمة كمان
    ...(grade ? { p_grade: grade } : {}),
  })
  save(fromRow(r))
  return account()!
}

/** مرة واحدة بس: لو اختار قبل كده (من موبايل تاني مثلًا) السيرفر بيرجّع سنته المتسجلة */
export async function setGrade(grade: Grade): Promise<Account> {
  if (!stored) throw new Error('no_account')
  if (!online) {
    localStorage.setItem('hg.local.grade', grade)
    save({ ...stored, grade, gradeSet: true, best: localBest(grade) })
    return account()!
  }
  const r = await rpc<AccountRow>('hg_set_grade', { p_token: stored.token, p_grade: grade })
  save(fromRow(r))
  return account()!
}

export async function setIcon(icon: string): Promise<Account> {
  if (!stored) throw new Error('no_account')
  if (!online) {
    localStorage.setItem('hg.local.icon', icon)
    save({ ...stored, icon })
    return account()!
  }
  const r = await rpc<AccountRow>('hg_set_icon', { p_token: stored.token, p_icon: icon })
  save(fromRow(r))
  return account()!
}

export function logout(): void {
  save(null)
}

// التجربة المحلية: الأسئلة والنقاط اللي على الجهاز بتاعة تانية بس
const localBest = (g: Grade): number => (g === 'bac2' ? progress.bestScore() : 0)

// ---------- الجولة ----------
let roundId = ''
let roundQs: RoundQuestion[] = []
const shows = new Map<number, Promise<unknown>>()
// المحلي بس: وقت ظهور كل سؤال
const shownAt = new Map<number, number>()

export async function startRound(): Promise<RoundQuestion[]> {
  shows.clear()
  shownAt.clear()
  const grade = toGrade(stored?.grade)
  if (!online || !stored) {
    if (grade !== 'bac2') throw new ServerError('no_questions')
    roundId = 'local'
    roundQs = progress.pickRound().map((q) => ({ id: q.id, text: q.text, choices: [...q.choices], level: q.level }))
    return roundQs
  }
  const r = await rpc<{ round: string; questions: RoundQuestion[] }>('hg_start_round', {
    p_token: stored.token,
    p_unit: UNITS[grade].id,
  }).catch(async (e: unknown) => {
    // السنة اتصححت من لوحة المستر واللعبة مفتوحة: نجيب الجديدة
    if (e instanceof ServerError && e.message === 'wrong_grade') await refreshAccount()
    throw e
  })
  roundId = r.round
  roundQs = r.questions
  return roundQs
}

/** السؤال ظهر على الشاشة: من هنا بيبدأ وقت الإجابة على السيرفر */
export function show(idx: number): void {
  if (!online || !stored) {
    shownAt.set(idx, performance.now())
    const q = QUESTIONS.find((x) => x.id === roundQs[idx]?.id)
    if (q) progress.markSeen(q)
    return
  }
  const p = rpc('hg_show', { p_token: stored.token, p_round: roundId, p_idx: idx })
  p.catch(() => undefined)
  shows.set(idx, p)
}

/** choice = رقم الاختيار في ترتيبه الأصلي، أو null لو الوقت خلص */
export async function answer(idx: number, choice: number | null): Promise<AnswerResult> {
  if (!online || !stored) {
    const q = QUESTIONS.find((x) => x.id === roundQs[idx]?.id)
    const secs = (performance.now() - (shownAt.get(idx) ?? performance.now())) / 1000
    const ok = !!q && choice !== null && choice === q.correct
    return { ok, correct: q?.correct ?? -1, points: ok ? 100 + Math.round(50 * Math.max(0, Math.min(1, (20 - secs) / 18))) : 0 }
  }
  // لازم السؤال يكون اتسجل إنه ظهر الأول. لو النت كان قاطع ساعتها نسجله دلوقتي، بدل ما إجابة صح تتحسب غلط
  const again = (): Promise<unknown> => rpc('hg_show', { p_token: stored!.token, p_round: roundId, p_idx: idx })
  await (shows.get(idx)?.catch(again) ?? again())
  return rpc<AnswerResult>('hg_answer', { p_token: stored.token, p_round: roundId, p_idx: idx, p_choice: choice })
}

export async function finish(won: boolean, localScore: number, coins = 0): Promise<FinishResult> {
  if (!online || !stored) {
    const rankBefore = progress.myRank()
    const hadBest = progress.bestScore() > 0
    const newBest = progress.recordScore(localScore) && hadBest
    const best = progress.bestScore()
    if (stored) {
      save({ ...stored, best, coins: (stored.coins ?? 0) + coins })
      saveLocalWallet()
    }
    return { score: localScore, best, newBest, rank: progress.myRank(), rankBefore, coinsAdded: coins }
  }
  const r = await rpc<{
    score: number
    best: number
    new_best: boolean
    rank: number
    rank_before: number
    coins_added?: number
    wallet?: number
  }>('hg_finish', {
    p_token: stored.token,
    p_round: roundId,
    p_won: won,
    p_coins: Math.max(0, Math.round(coins)),
  })
  save({ ...stored, best: r.best, coins: r.wallet ?? stored.coins ?? 0 })
  return {
    score: r.score,
    best: r.best,
    newBest: r.new_best,
    rank: r.rank,
    rankBefore: r.rank_before,
    coinsAdded: r.coins_added ?? 0,
  }
}

// ---------- المحل ----------
// من غير سيرفر (تجربة محلية): المحفظة على الجهاز
const LOCAL_WALLET = 'hg.local.wallet'
function localWallet(): Pick<Stored, 'coins' | 'owned' | 'equipped'> {
  try {
    const w = JSON.parse(localStorage.getItem(LOCAL_WALLET) ?? 'null') as Pick<Stored, 'coins' | 'owned' | 'equipped'> | null
    if (w) return { coins: w.coins ?? 0, owned: w.owned ?? [], equipped: w.equipped ?? {} }
  } catch {
    // نبدأ من صفر
  }
  return { coins: 0, owned: [], equipped: {} }
}
function saveLocalWallet(): void {
  if (!stored || stored.token !== 'local') return
  try {
    localStorage.setItem(LOCAL_WALLET, JSON.stringify({ coins: stored.coins, owned: stored.owned, equipped: stored.equipped }))
  } catch {
    // تصفح خاص
  }
}

/** يشتري صنف (لو مش عنده) ويلبسه. بيرمي ServerError('not_enough') لو العملات مش كفاية */
export async function buy(id: string): Promise<Account> {
  if (!stored) throw new Error('no_account')
  const item = shopItem(id)
  if (!item) throw new Error('bad_item')
  if (!online) {
    const owned = stored.owned ?? []
    const has = owned.includes(id)
    if (!has && (stored.coins ?? 0) < item.price) throw new ServerError('not_enough')
    save({
      ...stored,
      coins: (stored.coins ?? 0) - (has ? 0 : item.price),
      owned: has ? owned : [...owned, id],
      equipped: { ...(stored.equipped ?? {}), [item.slot]: id },
    })
    saveLocalWallet()
    return account()!
  }
  const r = await rpc<AccountRow>('hg_shop_buy', { p_token: stored.token, p_item: id })
  save(fromRow(r))
  return account()!
}

/** يلبس صنف عنده، أو يقلع (id = null) */
export async function equip(slot: Slot, id: string | null): Promise<Account> {
  if (!stored) throw new Error('no_account')
  if (!online) {
    const equipped = { ...(stored.equipped ?? {}) }
    if (id) equipped[slot] = id
    else delete equipped[slot]
    save({ ...stored, equipped })
    saveLocalWallet()
    return account()!
  }
  const r = await rpc<AccountRow>('hg_shop_equip', { p_token: stored.token, p_slot: slot, p_item: id })
  save(fromRow(r))
  return account()!
}

// ---------- الترتيب ----------
export async function board(): Promise<BoardResult> {
  if (!online || !stored) {
    if (stored && toGrade(stored.grade) !== 'bac2') return { top: [], me: null }
    const list = progress.leaderboard()
    const meIdx = list.findIndex((e) => e.me)
    return {
      top: list.slice(0, 13).map((e) => ({
        name: e.me ? (stored?.name ?? 'أنت') : e.name,
        icon: e.me ? (stored?.icon ?? null) : null,
        frame: e.me ? (stored?.equipped?.frame ?? null) : null,
        score: e.score,
        me: !!e.me,
      })),
      me: meIdx >= 0 ? { rank: meIdx + 1, score: list[meIdx].score } : null,
    }
  }
  return rpc<BoardResult>('hg_board', { p_token: stored.token })
}
