// لوحة المستر: أرقام الأسبوع، أعلى 3 طلبة، مستوى الطلبة في كل درس، أكتر أسئلة اتغلط فيها، وكل الطلبة + Excel.
// محمية بكلمة سر بتتعمل من SQL Editor (hg_admin_set_teacher_password)، والتحقق منها على السيرفر.
import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { installDomGuard } from '../dom-guard'
import './teacher.css'

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const PW_KEY = 'hg.teacher.pw'

const GRADES: Record<string, string> = { bac2: 'تانية بكالوريا', sec3: 'تالتة ثانوي' }
// أسماء الدروس زي ملفات المستر (المفتاح = أول رقم السؤال)
const LESSONS: Record<string, string> = {
  'u1-l1': 'بناء الدولة المصرية',
  'u1-l2': 'الدولة المصرية القديمة ومقاومة الاحتلال',
  'u1-l3': 'التحولات الكبرى في مصر (العصر الوسيط)',
  'u1-l4': 'التحولات الكبرى في مصر في العصر الحديث',
}
const gradeName = (g: string): string => GRADES[g] ?? g

interface TopRow {
  grade: string
  rank: number
  name: string
  phone: string
  score: number
  at: string
}
interface StudentRow {
  name: string
  phone: string
  grade: string
  joined: string
  rounds: number
  last: string | null
  best_ever: number
  week_best: number
}
interface LessonRow {
  lesson: string
  answered: number
  correct: number
}
interface HardRow {
  id: string
  text: string
  choices: string[]
  correct: number
  answered: number
  wrong: number
  top_wrong: number | null
  top_wrong_n: number
}
interface ErrorRow {
  msg: string
  ver: string | null
  place: string | null
  n: number
  last: string
  android: number
  ios: number
  pc: number
}
interface Report {
  errors: ErrorRow[]
  summary: { students: number; rounds: number; answered: number; correct: number }
  lessons: LessonRow[]
  hard: HardRow[]
  week_start: string
  current_week: string
  weeks: string[]
  players: Record<string, number>
  students_total: number
  top: TopRow[]
  students: StudentRow[]
}

class WrongPassword extends Error {}

async function fetchReport(password: string, week: string | null): Promise<Report> {
  const res = await fetch(`${URL_}/rest/v1/rpc/hg_teacher_report`, {
    method: 'POST',
    headers: { apikey: KEY_!, Authorization: `Bearer ${KEY_}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_password: password, p_week: week }),
  })
  const body = await res.text()
  if (!res.ok) {
    if (body.includes('wrong_password')) throw new WrongPassword()
    throw new Error(body)
  }
  return JSON.parse(body) as Report
}

// ---------- التواريخ (بأرقام إنجليزي، بتوقيت القاهرة) ----------
const DAY = 86_400_000
const fmtDay = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d}/${m}/${y}`
}
const weekLabel = (start: string): string => {
  const end = new Date(Date.parse(start + 'T00:00:00Z') + 6 * DAY).toISOString().slice(0, 10)
  return `من ${fmtDay(start).replace(/\/\d+$/, '')} إلى ${fmtDay(end)}`
}
// اليوم بس من غير الساعة
const fmtDate = (ts: string): string =>
  new Date(ts).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'numeric', year: 'numeric' })
const pct = (part: number, all: number): number => (all ? Math.round((part / all) * 100) : 0)
const num = (n: number): string => n.toLocaleString('en-US')

// ملف Excel: صفحة واحدة فيها كل الطلبة (مش أعلى 3 بس)، مرتبين بنقاط الأسبوع ده من الأعلى
async function downloadExcel(r: Report): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const bold = (value: string) => ({ value, fontWeight: 'bold' as const })
  const head = ['#', 'الاسم', 'رقم الموبايل', 'السنة', 'أعلى نقاط الأسبوع ده', 'أعلى نقاط من الأول', 'عدد الجولات', 'آخر لعب', 'اتسجل'].map(bold)
  const sorted = [...r.students].sort(
    (a, b) => (b.week_best ?? 0) - (a.week_best ?? 0) || (b.best_ever ?? 0) - (a.best_ever ?? 0),
  )
  const rows = sorted.map((st, i) => [
    { value: i + 1 },
    { value: st.name },
    { value: st.phone },
    { value: gradeName(st.grade) },
    { value: st.week_best },
    { value: st.best_ever },
    { value: st.rounds },
    { value: st.last ? fmtDate(st.last) : '' },
    { value: fmtDate(st.joined) },
  ])
  await writeXlsxFile([
    {
      data: [head, ...rows],
      sheet: 'كل الطلبة',
      rightToLeft: true,
      columns: [{ width: 6 }, { width: 20 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 18 }, { width: 12 }, { width: 14 }, { width: 14 }],
    },
  ]).toFile(`الطلبة ${r.week_start}.xlsx`)
}

function Panel() {
  const [pw, setPw] = useState(() => sessionStorage.getItem(PW_KEY) ?? '')
  const [typed, setTyped] = useState('')
  const [week, setWeek] = useState<string | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')

  const load = useCallback(async (password: string, w: string | null) => {
    setBusy(true)
    setError('')
    try {
      const r = await fetchReport(password, w)
      sessionStorage.setItem(PW_KEY, password)
      setPw(password)
      setReport(r)
    } catch (e) {
      if (e instanceof WrongPassword) {
        sessionStorage.removeItem(PW_KEY)
        setPw('')
        setReport(null)
        setError('كلمة السر غلط')
      } else {
        console.warn(e)
        setError('النت فاصل أو السيرفر مش متاح.. جرّب تاني')
      }
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (pw) void load(pw, week)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week])

  if (!URL_ || !KEY_) return <div className="t-card">السيرفر مش متظبط (VITE_SUPABASE_URL).</div>

  if (!pw || !report) {
    return (
      <form
        className="t-card t-login"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed) void load(typed, week)
        }}
      >
        <h1>لوحة المستر</h1>
        <label htmlFor="pw">كلمة السر</label>
        <input id="pw" type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} />
        {error && <p className="t-error">{error}</p>}
        <button type="submit" disabled={busy || !typed}>
          {busy ? 'لحظة…' : 'دخول'}
        </button>
      </form>
    )
  }

  const weeks = report.weeks.includes(report.current_week) ? report.weeks : [report.current_week, ...report.weeks]
  const grades = Object.keys(GRADES).filter((g) => g === 'bac2' || report.top.some((t) => t.grade === g))
  return (
    <div className="t-wrap">
      <header className="t-head">
        <div className="t-row">
          <h1>لوحة المستر</h1>
          <button
            className="t-link"
            onClick={() => {
              sessionStorage.removeItem(PW_KEY)
              setPw('')
              setReport(null)
              setTyped('')
            }}
          >
            خروج
          </button>
        </div>
        <label htmlFor="week">الأسبوع</label>
        <select id="week" value={report.week_start} onChange={(e) => setWeek(e.target.value)} disabled={busy}>
          {weeks.map((w) => (
            <option key={w} value={w}>
              {weekLabel(w)}
              {w === report.current_week ? ' (الأسبوع ده)' : ''}
            </option>
          ))}
        </select>
        <dl className="t-stats">
          <Stat label="طلبة لعبوا" value={num(report.summary.students)} />
          <Stat label="جولات خلصت" value={num(report.summary.rounds)} />
          <Stat label="إجابات صح" value={report.summary.answered ? `${pct(report.summary.correct, report.summary.answered)}%` : '-'} />
          <Stat label="كل المسجلين" value={num(report.students_total)} />
        </dl>
      </header>
      {error && <p className="t-error">{error}</p>}

      {grades.map((g) => {
        const rows = report.top.filter((t) => t.grade === g)
        return (
          <div key={g} className="t-card">
            <h2>أعلى 3 في الأسبوع: {gradeName(g)}</h2>
            {rows.length === 0 ? (
              <p className="t-empty">محدش لعب في الأسبوع ده.</p>
            ) : (
              <table className="t-table">
                <thead>
                  <tr>
                    <th />
                    <th>الاسم</th>
                    <th>الموبايل</th>
                    <th>النقاط</th>
                    <th>اليوم</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.rank}>
                      <td>
                        <span className={`t-rank t-rank-${t.rank}`}>{t.rank}</span>
                      </td>
                      <td>{t.name}</td>
                      <td dir="ltr">
                        <a href={`tel:${t.phone}`}>{t.phone}</a>
                      </td>
                      <td className="t-score">{num(t.score)}</td>
                      <td dir="ltr" className="t-time">
                        {fmtDate(t.at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )
      })}

      <Lessons rows={report.lessons} />
      <HardQuestions rows={report.hard} />

      <AllStudents rows={report.students} search={search} onSearch={setSearch} />

      <button className="t-excel" disabled={busy || report.students.length === 0} onClick={() => void downloadExcel(report)}>
        تنزيل Excel
      </button>
      <TechErrors rows={report.errors} />
      <p className="t-note">
        عند التعادل في النقاط، الأسبق هو الأعلى. الأسبوع من السبت للجمعة بتوقيت القاهرة. كل طالب متسجل مرة واحدة برقم
        موبايله. ملف Excel فيه كل الطلبة، مرتبين بنقاط الأسبوع ده.
      </p>
    </div>
  )
}

function Stat(props: { label: string; value: string }) {
  return (
    <div>
      <dt>{props.label}</dt>
      <dd>{props.value}</dd>
    </div>
  )
}

// نسبة الإجابات الصح في كل درس: أخضر من 75%، برتقالي من 50%، أحمر تحت كده
function Lessons(props: { rows: LessonRow[] }) {
  return (
    <div className="t-card">
      <h2>مستوى الطلبة في كل درس</h2>
      <ul className="t-lessons">
        {Object.entries(LESSONS).map(([id, title], i) => {
          const r = props.rows.find((x) => x.lesson === id)
          const p = r ? pct(r.correct, r.answered) : 0
          return (
            <li key={id}>
              <div className="t-row">
                <span>
                  {i + 1}. {title}
                </span>
                <b>{r ? `${p}%` : '-'}</b>
              </div>
              <div className="t-track">
                <div className={p >= 75 ? 't-good' : p >= 50 ? 't-mid' : 't-bad'} style={{ width: `${p}%` }} />
              </div>
              <small>{r ? `${num(r.correct)} صح من ${num(r.answered)} إجابة` : 'مفيش إجابات في الأسبوع ده'}</small>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// رسايل الأخطاء اللي اللعبة بتسجلها (src/errors.ts) بكلام مفهوم: العنوان، وإيه اللي الطالب شافه، ووقت الحل
// (لما نحل عطل نكتب وقت الحل هنا). رقم نسخة اللعبة هو وقت بنائها، فلو العطل ظهر في نسخة أحدث من الحل يبقى رجع.
const LOAD_FIX = '2026-12-22T22:06:00Z'
// حل وقفة الرسومات ورفض الصوت على الأيفون
const GFX_AUDIO_FIX = '2026-12-26T21:59:00Z'
// الذاكرة الأخف، واللعبة اللي بتستنى كارت الشاشة بدل ما تقع
const GFX_FIX = '2026-12-27T15:27:00Z'
// صورة محمد علي اللي بترجع فاضية من المتصفح
const ALI_FIX = '2026-12-28T16:45:00Z'
// الترجمة التلقائية كانت بتوقّع اللعبة (dom-guard.ts)
const TRANSLATE_FIX = '2026-12-28T16:53:00Z'
/** مش عطل محتاج حل: اللعبة بتتصرف فيه لوحدها */
const SELF_HEALED = 'self'
/** الموبايل نفسه مش قادر، مش اللعبة: الطالب بيظهرله يعمل إيه */
const DEVICE = 'device'
const ERROR_KINDS: [RegExp, string, string, string?][] = [
  [/^teacher model failed/, 'شكل المستر ما اتحمّلش', 'غالبًا النت قطع واللعبة بتفتح. الطالب لعب عادي بشكل بديل بسيط.', LOAD_FIX],
  [/^ali model failed/, 'شكل محمد علي باشا ما اتحمّلش', 'النت قطع، أو متصفح الطالب رجّع الصورة فاضية. الطالب لعب عادي بشكل بديل بسيط.', ALI_FIX],
  [/^webgl context lost/, 'الرسومات وقفت أثناء اللعب', 'الموبايل وقّف الرسومات، والصورة اتأخرت أو الطالب قفل اللعبة قبل ما ترجع. اللعبة بتحفظ الجولة وتفضل تحاول طول ما هي مفتوحة.', DEVICE],
  [/^webgl recovered/, 'الرسومات وقفت لحظة ورجعت', 'اللعبة وقّفت الجري ورجّعت الصورة لوحدها، والطالب كمّل من مكانه.', SELF_HEALED],
  [/^webgl left early/, 'الطالب خرج والصورة بترجع', 'الصورة وقفت لحظة، والطالب قفل اللعبة قبل ما ترجع.', SELF_HEALED],
  [/^webgl opened late/, 'اللعبة فتحت متأخر', 'الموبايل كان مشغول ورفض يفتح الرسومات، واللعبة استنت وفتحت لوحدها.', SELF_HEALED],
  [/^webgl unavailable/, 'موبايل مش قادر يشغّل الرسومات', 'المتصفح قديم أو ذاكرة الموبايل مليانة. الطالب بيظهرله يعمل إيه، واللعبة بتفضل تحاول.', DEVICE],
  [/Error creating WebGL context/, 'اللعبة ما فتحتش عند الطالب', 'الموبايل رفض يفتح الرسومات فالصفحة كانت بتقع. دلوقتي اللعبة بتستنى وتفتح لوحدها.', GFX_FIX],
  [/WebViewJavascriptBridge/, 'رسالة من تطبيق تاني', 'الطالب فتح الرابط من جوه تطبيق (زي فيسبوك)، والخطأ من التطبيق نفسه. اللعبة ما اتأثرتش.', GFX_FIX],
  [/^crash: .*(removeChild|insertBefore)/, 'الترجمة التلقائية وقّعت اللعبة', 'متصفح الطالب ترجم الصفحة لوحده وغيّر الكلام من ورا اللعبة. الترجمة اتقفلت على اللعبة، ولو حد ترجم بالعافية هتكمّل عادي.', TRANSLATE_FIX],
  [/^crash: /, 'اللعبة وقفت فجأة', 'خطأ في الكود، والطالب ظهرله زرار يفتح اللعبة تاني. ابعت التفاصيل للمبرمج.'],
  [/Failed to start the audio device/, 'الصوت ما اشتغلش على الآيفون', 'الآيفون بيرفض الصوت لو فيه مكالمة أو تطبيق تاني شغال. اللعبة نفسها كانت شغالة، وبقت تحاول تشغّل الصوت مع كل لمسة.', GFX_AUDIO_FIX],
  [/^audio still refused/, 'الموبايل فضل رافض يشغّل الصوت', 'غالبًا فيه مكالمة أو تطبيق تاني ماسك الصوت. الطالب لعب عادي من غير صوت.'],
  [/^finish rejected/, 'نتيجة جولة ما اتحفظتش', 'السيرفر رفض نتيجة الجولة، فنقاطها ممكن ما تكونش اتحسبت.'],
]

interface ErrorGroup {
  title: string
  hint: string
  fixedAt?: string
  /** وقت بناء أحدث نسخة ظهر فيها العطل */
  built: number
  n: number
  last: string
  android: number
  ios: number
  pc: number
  raw: string[]
}

// الرسايل اللي ليها نفس المعنى بتتجمع في سطر واحد؛ وأي رسالة مش معروفة بتفضل لوحدها
function groupErrors(rows: ErrorRow[]): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>()
  for (const r of rows) {
    const kind = ERROR_KINDS.find(([re]) => re.test(r.msg))
    const key = kind ? kind[1] : r.msg
    const built = parseInt(r.ver ?? '', 36) || Date.parse(r.last)
    const raw = r.place ? `${r.msg} (${r.place})` : r.msg
    const g = groups.get(key)
    if (!g) {
      const [title, hint] = kind ? [kind[1], kind[2]] : ['خطأ في اللعبة', 'خطأ مش معروف. ابعت التفاصيل للمبرمج.']
      groups.set(key, { title, hint, fixedAt: kind?.[3], built, n: r.n, last: r.last, android: r.android, ios: r.ios, pc: r.pc, raw: [raw] })
      continue
    }
    g.n += r.n
    g.android += r.android
    g.ios += r.ios
    g.pc += r.pc
    g.raw.push(raw)
    g.built = Math.max(g.built, built)
    if (Date.parse(r.last) > Date.parse(g.last)) g.last = r.last
  }
  // اللي لسه ما اتحلش الأول
  return [...groups.values()].sort((a, b) => Number(isFixed(a)) - Number(isFixed(b)) || b.n - a.n)
}
const isFixed = (g: ErrorGroup): boolean => g.fixedAt === SELF_HEALED || g.fixedAt === DEVICE || (!!g.fixedAt && g.built < Date.parse(g.fixedAt))

function TechErrors(props: { rows: ErrorRow[] }) {
  const groups = groupErrors(props.rows)
  const [copied, setCopied] = useState(false)
  // كل الأعطال بتفاصيلها مرة واحدة، من غير ما يفتح كل واحد لوحده
  const copy = (): void => {
    const text = props.rows
      .map((r) => `${r.n}x | ${r.msg} | ${r.place ?? ''} | v ${r.ver ?? ''} | android ${r.android} ios ${r.ios} pc ${r.pc} | ${r.last}`)
      .join('\n')
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    }, () => undefined)
  }
  return (
    <div className="t-card">
      <div className="t-row">
        <h2>الأعطال الفنية</h2>
        {groups.length > 0 && (
          <button className="t-copy" onClick={copy}>
            {copied ? 'اتنسخ' : 'انسخ للمبرمج'}
          </button>
        )}
      </div>
      {groups.length === 0 ? (
        <p className="t-empty">مفيش أعطال اتسجلت في الأسبوع ده.</p>
      ) : (
        <ul className="t-errors">
          {groups.map((g) => (
            <li key={g.raw[0]}>
              <div className="t-row">
                <strong>
                  {g.title}{' '}
                  {isFixed(g) ? (
                    <span className="t-tag t-tag-good">{g.fixedAt === SELF_HEALED ? 'رجعت لوحدها' : g.fixedAt === DEVICE ? 'من الموبايل نفسه' : 'اتحل'}</span>
                  ) : (
                    <span className="t-tag t-tag-bad">{g.fixedAt ? 'رجع بعد الحل' : 'لسه ما اتحلش'}</span>
                  )}
                </strong>
                <b className="t-wrong">{g.n === 1 ? 'مرة واحدة' : g.n === 2 ? 'مرتين' : `${num(g.n)} ${g.n <= 10 ? 'مرات' : 'مرة'}`}</b>
              </div>
              <p>{g.hint}</p>
              {isFixed(g) && g.fixedAt !== SELF_HEALED && g.fixedAt !== DEVICE && <p className="t-fixed">اتحل يوم {fmtDate(g.fixedAt!)}، وما ظهرش تاني من بعدها.</p>}
              <small>
                آخر مرة {fmtDate(g.last)}
                {g.android > 0 && ` • أندرويد ${num(g.android)}`}
                {g.ios > 0 && ` • آيفون ${num(g.ios)}`}
                {g.pc > 0 && ` • كمبيوتر ${num(g.pc)}`}
              </small>
              <details open={!isFixed(g)}>
                <summary>تفاصيل للمبرمج</summary>
                {g.raw.map((m) => (
                  <code key={m} dir="ltr">
                    {m}
                  </code>
                ))}
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function HardQuestions(props: { rows: HardRow[] }) {
  return (
    <div className="t-card">
      <h2>أكتر أسئلة الطلبة غلطوا فيها</h2>
      {props.rows.length === 0 ? (
        <p className="t-empty">لسه مفيش إجابات كفاية. السؤال بيظهر هنا بعد 5 إجابات عليه.</p>
      ) : (
        <ol className="t-hard">
          {props.rows.map((q) => (
            <li key={q.id}>
              <div className="t-row">
                <strong>{q.text}</strong>
                <b className="t-wrong">{pct(q.wrong, q.answered)}% غلط</b>
              </div>
              <p>
                <span className="t-tag t-tag-good">الصح</span> {q.choices[q.correct]}
              </p>
              {q.top_wrong !== null && (
                <p>
                  <span className="t-tag t-tag-bad">أكتر غلطة</span> {q.choices[q.top_wrong]}{' '}
                  <small>(اتختارت {num(q.top_wrong_n)} من {num(q.answered)})</small>
                </p>
              )}
              <small>{LESSONS[q.id.slice(0, 5)] ?? ''}</small>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// كل الطلبة اللي دخلوا اللعبة: كل رقم موبايل مرة واحدة، الأحدث لعبًا الأول
function AllStudents(props: { rows: StudentRow[]; search: string; onSearch(v: string): void }) {
  const q = props.search.trim()
  const digits = q.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\D/g, '')
  const rows = q
    ? props.rows.filter((r) => r.name.includes(q) || (digits.length >= 3 && r.phone.includes(digits)))
    : props.rows
  return (
    <div className="t-card">
      <h2>كل الطلبة ({num(props.rows.length)})</h2>
      <input
        className="t-search"
        type="search"
        placeholder="دوّر بالاسم أو رقم الموبايل"
        value={props.search}
        onChange={(e) => props.onSearch(e.target.value)}
      />
      {rows.length === 0 ? (
        <p className="t-empty">{q ? 'مفيش طالب بالاسم أو الرقم ده.' : 'لسه محدش اتسجل.'}</p>
      ) : (
        <div className="t-scroll">
          <table className="t-table t-all">
            <thead>
              <tr>
                <th>الاسم</th>
                <th>الموبايل</th>
                <th>نقاط الأسبوع</th>
                <th>أعلى نقاط</th>
                <th>الجولات</th>
                <th>آخر لعب</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.phone}>
                  <td>{r.name}</td>
                  <td dir="ltr">
                    <a href={`tel:${r.phone}`}>{r.phone}</a>
                  </td>
                  <td className="t-score">{r.week_best ? num(r.week_best) : '-'}</td>
                  <td>{num(r.best_ever)}</td>
                  <td>{num(r.rounds)}</td>
                  <td dir="ltr" className="t-time">
                    {r.last ? fmtDate(r.last) : 'ما لعبش لسه'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

installDomGuard()
createRoot(document.getElementById('root')!).render(<Panel />)
