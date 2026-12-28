// لوحة المستر: ملء الشاشة، وكل قسم ليه زرار في القايمة اللي على الشمال (ملخص الأسبوع، الطلبة + Excel، الدروس، الأسئلة، الأعطال).
// محمية بكلمة سر بتتعمل من SQL Editor (hg_admin_set_teacher_password)، والتحقق منها على السيرفر.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { UNITS, type Grade } from '../content/grades'
import { installDomGuard } from '../dom-guard'
import './teacher.css'

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const PW_KEY = 'hg.teacher.pw'
const GRADE_KEY = 'hg.teacher.grade'

const GRADES: Record<Grade, string> = { bac2: 'تانية بكالوريا', sec3: 'تالتة ثانوي' }
const otherGrade = (g: Grade): Grade => (g === 'bac2' ? 'sec3' : 'bac2')
// أسماء الدروس زي ملفات المستر (المفتاح = أول رقم السؤال). درس من غير اسم هنا بيظهر برقمه.
const LESSONS: Record<Grade, Record<string, string>> = {
  bac2: {
    'u1-l1': 'بناء الدولة المصرية',
    'u1-l2': 'الدولة المصرية القديمة ومقاومة الاحتلال',
    'u1-l3': 'التحولات الكبرى في مصر (العصر الوسيط)',
    'u1-l4': 'التحولات الكبرى في مصر في العصر الحديث',
  },
  sec3: {
    'c1-l1': 'المحاولات الفرنسية والثورة الفرنسية',
    'c1-l2': 'أحوال المجتمع المصري قبل الحملة',
    'c1-l3': 'أحداث الحملة بقيادة نابليون',
    'c1-l4': 'كليبر ومينو وآثار الحملة',
  },
}
const lessonName = (g: Grade, id: string): string => {
  const m = /^(([uc])(\d+))-l(\d+)/.exec(id)
  if (!m) return ''
  const lesson = `الدرس ${m[4]}`
  // اسم الفصل المفتوح مكتوب فوق في الصفحة، فمش محتاج يتكرر مع كل درس
  return LESSONS[g][m[0]] ?? (`${g}-${m[1]}` === UNITS[g].id ? lesson : `${m[2] === 'c' ? 'الفصل' : 'الوحدة'} ${m[3]}، ${lesson}`)
}

interface TopRow {
  rank: number
  name: string
  phone: string
  score: number
  at: string
}
interface StudentRow {
  name: string
  phone: string
  grade: Grade
  /** false = لسه ما اختارش سنته، ومحسوب على تانية مؤقتًا */
  grade_set: boolean
  joined: string
  rounds: number
  last: string | null
  best_ever: number
  week_best: number
  /** وقت نقاط الأسبوع (null = ما لعبش). النص زي ما راجع من السيرفر، بالميكروثانية */
  week_best_at: string | null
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
  grade: Grade
  week_start: string
  current_week: string
  weeks: string[]
  /** عدد أسئلة السنة الشغالة على السيرفر */
  questions: number
  students_total: number
  top: TopRow[]
  students: StudentRow[]
}

/** ليه القسم فاضي: أسئلة السنة لسه ما اتضافتش، ولا محدش لعب في الأسبوع المعروض */
const emptyReason = (r: Report): string =>
  r.questions === 0
    ? `أسئلة ${GRADES[r.grade]} لسه ما اتضافتش. أول ما تتضاف والطلبة يلعبوا، الأرقام هتظهر هنا.`
    : r.summary.students === 0
      ? `محدش من طلبة ${GRADES[r.grade]} لعب في الأسبوع ده.`
      : ''

class WrongPassword extends Error {}

async function teacherRpc(fn: string, args: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY_!, Authorization: `Bearer ${KEY_}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const body = await res.text()
  if (!res.ok) {
    if (body.includes('wrong_password')) throw new WrongPassword()
    throw new Error(body)
  }
  return body
}
const fetchReport = async (password: string, week: string | null, grade: Grade): Promise<Report> =>
  JSON.parse(await teacherRpc('hg_teacher_report', { p_password: password, p_week: week, p_grade: grade })) as Report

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

// ملف Excel: صفحة واحدة فيها كل طلبة السنة المفتوحة (مش أعلى 3 بس)، مرتبين بنقاط الأسبوع ده من الأعلى
async function downloadExcel(r: Report): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const bold = (value: string) => ({ value, fontWeight: 'bold' as const })
  const head = ['#', 'الاسم', 'رقم الموبايل', 'السنة', 'أعلى نقاط الأسبوع ده', 'أعلى نقاط من الأول', 'عدد الجولات', 'آخر لعب', 'اتسجل'].map(bold)
  // نفس ترتيب «أعلى 3» وترتيب اللعبة: النقاط، وعند التعادل الأسبق أعلى. المقارنة بالنص لأن Date بيضيّع الميكروثانية
  const at = (st: StudentRow): string => st.week_best_at ?? ''
  const sorted = [...r.students].sort(
    (a, b) =>
      (b.week_best ?? 0) - (a.week_best ?? 0) ||
      (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) ||
      (b.best_ever ?? 0) - (a.best_ever ?? 0),
  )
  const rows = sorted.map((st, i) => [
    { value: i + 1 },
    { value: st.name },
    { value: st.phone },
    { value: GRADES[st.grade] },
    { value: st.week_best },
    { value: st.best_ever },
    { value: st.rounds },
    { value: st.last ? fmtDate(st.last) : '' },
    { value: fmtDate(st.joined) },
  ])
  await writeXlsxFile([
    {
      data: [head, ...rows],
      sheet: GRADES[r.grade],
      rightToLeft: true,
      columns: [{ width: 6 }, { width: 20 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 18 }, { width: 12 }, { width: 14 }, { width: 14 }],
    },
  ]).toFile(`طلبة ${GRADES[r.grade]} ${r.week_start}.xlsx`)
}

// ---------- الأقسام (القسم المفتوح في الرابط، فتحديث الصفحة ما بيرجّعش للأول) ----------
type Section = 'week' | 'students' | 'lessons' | 'hard' | 'errors'
const SECTIONS: { id: Section; title: string; icon: string }[] = [
  { id: 'week', title: 'ملخص الأسبوع', icon: 'M4 20V10m6 10V4m6 16v-7m5 7H2' },
  { id: 'students', title: 'كل الطلبة', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7M18.5 14.5A6 6 0 0 1 22 20v1' },
  { id: 'lessons', title: 'مستوى الدروس', icon: 'M12 6c-2-1.6-5-2-9-2v14c4 0 7 .4 9 2 2-1.6 5-2 9-2V4c-4 0-7 .4-9 2Zm0 0v14' },
  { id: 'hard', title: 'الأسئلة الصعبة', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.3 9.3a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2.9-1.2 1.8M12 17h.01' },
  { id: 'errors', title: 'الأعطال الفنية', icon: 'M12 4 2.5 20h19L12 4Zm0 6v4.5M12 17.2h.01' },
]
const readSection = (): Section => SECTIONS.find((s) => s.id === location.hash.slice(1))?.id ?? 'week'

const savedGrade = (): Grade => (sessionStorage.getItem(GRADE_KEY) === 'sec3' ? 'sec3' : 'bac2')

function Panel() {
  const [pw, setPw] = useState(() => sessionStorage.getItem(PW_KEY) ?? '')
  const [typed, setTyped] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [fixing, setFixing] = useState<StudentRow | null>(null)
  const [section, setSection] = useState<Section>(readSection)

  useEffect(() => {
    const onHash = (): void => setSection(readSection())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const load = useCallback(async (password: string, w: string | null, g: Grade) => {
    setBusy(true)
    setError('')
    try {
      const r = await fetchReport(password, w, g)
      sessionStorage.setItem(PW_KEY, password)
      sessionStorage.setItem(GRADE_KEY, r.grade)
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
    if (pw) void load(pw, null, savedGrade())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!URL_ || !KEY_) return <div className="t-card">السيرفر مش متظبط (VITE_SUPABASE_URL).</div>

  if (!pw || !report) {
    return (
      <form
        className="t-card t-login"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed) void load(typed, null, savedGrade())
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
  const openErrors = groupErrors(report.errors).filter((g) => !isFixed(g)).length
  return (
    <div className="t-app">
      <main className="t-main">
        <header className="t-bar">
          <div>
            <h1>{SECTIONS.find((s) => s.id === section)!.title}</h1>
            {section !== 'errors' && (
              <p className="t-unit">
                {UNITS[report.grade].name}: {UNITS[report.grade].title}
              </p>
            )}
          </div>
          {/* السنة المعلّمة هي سنة الأرقام المعروضة فعلًا، فلو التحميل فشل ما يحصلش لخبطة. الأعطال مشتركة. */}
          {section !== 'errors' && (
            <div className="t-grades" role="group" aria-label="السنة">
              {(Object.keys(GRADES) as Grade[]).map((g) => (
                <button key={g} aria-pressed={g === report.grade} disabled={busy} onClick={() => g !== report.grade && void load(pw, report.week_start, g)}>
                  {GRADES[g]}
                </button>
              ))}
            </div>
          )}
          <div className="t-week">
            <label htmlFor="week">الأسبوع</label>
            <select id="week" value={report.week_start} onChange={(e) => void load(pw, e.target.value, report.grade)} disabled={busy}>
              {weeks.map((w) => (
                <option key={w} value={w}>
                  {weekLabel(w)}
                  {w === report.current_week ? ' (الأسبوع ده)' : ''}
                </option>
              ))}
            </select>
          </div>
        </header>
        <div key={section} className={`t-page t-page-${section}`} aria-busy={busy}>
          {error && <p className="t-error">{error}</p>}
          {section === 'week' && <WeekSummary report={report} />}
          {section === 'students' && (
            <AllStudents
              rows={report.students}
              grade={report.grade}
              notice={report.questions === 0 ? emptyReason(report) : ''}
              search={search}
              onSearch={setSearch}
              busy={busy}
              onExcel={() => void downloadExcel(report)}
              onFixGrade={setFixing}
            />
          )}
          {section === 'lessons' && <Lessons rows={report.lessons} grade={report.grade} empty={emptyReason(report)} />}
          {section === 'hard' && <HardQuestions rows={report.hard} grade={report.grade} empty={emptyReason(report)} />}
          {section === 'errors' && <TechErrors rows={report.errors} />}
        </div>
      </main>
      <aside className="t-side">
        <div className="t-brand">لوحة المستر</div>
        <nav aria-label="أقسام اللوحة">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} aria-current={s.id === section ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={s.icon} />
              </svg>
              <span>{s.title}</span>
              {s.id === 'errors' && openErrors > 0 && <b title="أعطال لسه ما اتحلتش">{openErrors}</b>}
            </a>
          ))}
        </nav>
        <button
          className="t-exit"
          onClick={() => {
            sessionStorage.removeItem(PW_KEY)
            setPw('')
            setReport(null)
            setTyped('')
          }}
        >
          خروج
        </button>
      </aside>
      {fixing && (
        <FixGrade
          student={fixing}
          password={pw}
          onClose={() => setFixing(null)}
          onDone={() => {
            setFixing(null)
            void load(pw, report.week_start, report.grade)
          }}
        />
      )}
    </div>
  )
}

function WeekSummary({ report }: { report: Report }) {
  return (
    <>
      <dl className="t-stats">
        <Stat label="طلبة لعبوا" value={num(report.summary.students)} />
        <Stat label="جولات خلصت" value={num(report.summary.rounds)} />
        <Stat label="إجابات صح" value={report.summary.answered ? `${pct(report.summary.correct, report.summary.answered)}%` : '-'} />
        <Stat label="كل المسجلين في السنة" value={num(report.students_total)} />
      </dl>
      <TopThree grade={report.grade} rows={report.top} empty={emptyReason(report)} />
      <p className="t-note">عند التعادل في النقاط، الأسبق هو الأعلى. الأسبوع من السبت للجمعة بتوقيت القاهرة.</p>
    </>
  )
}

function TopThree({ grade, rows, empty }: { grade: Grade; rows: TopRow[]; empty: string }) {
  return (
    <div className="t-card">
      <h2>أعلى 3 في الأسبوع: {GRADES[grade]}</h2>
      {rows.length === 0 ? (
        <p className="t-empty">{empty || 'لسه محدش خلّص جولة في الأسبوع ده.'}</p>
      ) : (
        <table className="t-table t-top">
          <thead>
            <tr>
              <th aria-label="المركز" />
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
                <td>
                  <a dir="ltr" href={`tel:${t.phone}`}>{t.phone}</a>
                </td>
                <td className="t-score">{num(t.score)}</td>
                <td className="t-time">{fmtDate(t.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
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
function Lessons(props: { rows: LessonRow[]; grade: Grade; empty: string }) {
  // الدروس المعروفة حتى لو مالهاش إجابات، ومعاها أي درس جديد ليه إجابات
  const ids = [...new Set([...Object.keys(LESSONS[props.grade]), ...props.rows.map((r) => r.lesson)])]
  return (
    <>
      {props.empty && <p className="t-card t-empty">{props.empty}</p>}
      <ul className="t-lessons">
        {ids.map((id, i) => {
          const r = props.rows.find((x) => x.lesson === id)
          const p = r ? pct(r.correct, r.answered) : 0
          return (
            <li key={id} className="t-card">
              <div className="t-row">
                <span>
                  {LESSONS[props.grade][id] && `${i + 1}. `}
                  {lessonName(props.grade, id)}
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
      <p className="t-note">النسبة هي الإجابات الصح من كل إجابات الطلبة في الأسبوع.</p>
    </>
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
  // كروم / فايرفوكس / سفاري. أي سبب تاني لـ harbor failed بيفضل خطأ في اللعبة
  [/^harbor failed: .*(dynamically imported module|Importing a module script failed|Load failed|NetworkError|timeout)/, 'شارع إسكندرية ما اتحمّلش', 'غالبًا نت الطالب قطع وهو بيحمّل الشارع. اللعبة كمّلت في شارع القاهرة بأسئلة سنته عادي.', DEVICE],
  [/^harbor build failed/, 'شارع إسكندرية ما اتبناش', 'غالبًا ذاكرة الموبايل مليانة. الطالب كمّل في شارع القاهرة بأسئلة سنته. لو اتكرر على موبايلات كتير ابعت التفاصيل للمبرمج.'],
  [/^crash: .*(removeChild|insertBefore)/, 'الترجمة التلقائية وقّعت اللعبة', 'متصفح الطالب ترجم الصفحة لوحده وغيّر الكلام من ورا اللعبة. الترجمة اتقفلت على اللعبة، ولو حد ترجم بالعافية هتكمّل عادي.', TRANSLATE_FIX],
  [/^world image failed/, 'صورة من الشارع ما اتحمّلتش', 'النت شغال والصورة بتفشل كذا مرة. الطالب بيلعب وحتة من الشارع ناقصة، واللعبة بتفضل تحاول. لو اتكررت لنفس الصورة ابعت التفاصيل للمبرمج.'],
  [/^load stalled/, 'التحميل علّق عند الطالب', 'نت الطالب وقف في نص التحميل. اللعبة فتحت من غير ما تستنى، والناقص بيركب لوحده لما يوصل.', DEVICE],
  [/^server busy/, 'السيرفر ما ردش', 'السيرفر كان مشغول أو واقع لحظة، بعد 3 محاولات. الطالب ظهرله يجرّب تاني.'],
  [/^server rejected/, 'السيرفر رفض طلب من اللعبة', 'طلب زي بداية الجولة أو الإجابة اترفض. ابعت التفاصيل للمبرمج.'],
  [/^question missing/, 'جولة ناقصة أسئلة', 'السيرفر رجّع أقل من 20 سؤال. اللعبة عدّت السؤال الناقص والطالب كمّل. راجع عدد الأسئلة الشغالة.'],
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
      {groups.length > 0 && (
        <button className="t-copy" onClick={copy}>
          {copied ? 'اتنسخ' : 'انسخ للمبرمج'}
        </button>
      )}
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

function HardQuestions(props: { rows: HardRow[]; grade: Grade; empty: string }) {
  return (
    <div className="t-card">
      <h2>أكتر 10 أسئلة الطلبة غلطوا فيها</h2>
      {props.rows.length === 0 ? (
        <p className="t-empty">{props.empty || 'لسه مفيش إجابات كفاية. السؤال بيظهر هنا بعد 5 إجابات عليه.'}</p>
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
              <small>{lessonName(props.grade, q.id)}</small>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// تأكيد نقل طالب اختار سنة غلط
function FixGrade(props: { student: StudentRow; password: string; onClose(): void; onDone(): void }) {
  const { student: st } = props
  const to = otherGrade(st.grade)
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => ref.current?.showModal(), [])
  const move = async (): Promise<void> => {
    setBusy(true)
    setFailed(false)
    try {
      await teacherRpc('hg_teacher_set_grade', { p_password: props.password, p_phone: st.phone, p_grade: to })
      props.onDone()
    } catch (e) {
      console.warn(e)
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <dialog ref={ref} className="t-dialog" aria-labelledby="fix-title" onClose={props.onClose} onCancel={(e) => busy && e.preventDefault()}>
      <h2 id="fix-title">
        تنقل {st.name} إلى {GRADES[to]}؟
      </h2>
      <p>
        هياخد أسئلة {GRADES[to]} وترتيبها، ومش هيظهر في ترتيب {GRADES[st.grade]} الأسبوع ده. نقاطه القديمة مش هتتمسح، ولو رجّعته هترجع معاه.
      </p>
      {failed && <p className="t-error">ما اتنقلش. اتأكد من النت وجرّب تاني.</p>}
      <div className="t-dialog-row">
        <button className="t-excel" disabled={busy} onClick={() => void move()}>
          {busy ? 'لحظة…' : 'انقله'}
        </button>
        <button className="t-copy" disabled={busy} onClick={() => ref.current?.close()}>
          إلغاء
        </button>
      </div>
    </dialog>
  )
}

// كل طلبة السنة المفتوحة: كل رقم موبايل مرة واحدة، الأحدث لعبًا الأول
function AllStudents(props: { rows: StudentRow[]; grade: Grade; notice: string; search: string; onSearch(v: string): void; busy: boolean; onExcel(): void; onFixGrade(st: StudentRow): void }) {
  const unset = props.rows.filter((r) => !r.grade_set).length
  const q = props.search.trim()
  const digits = q.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\D/g, '')
  const rows = q
    ? props.rows.filter((r) => r.name.includes(q) || (digits.length >= 3 && r.phone.includes(digits)))
    : props.rows
  return (
    <div className="t-card t-fill">
      <div className="t-tools">
      <input
        className="t-search"
        type="search"
        placeholder="دوّر بالاسم أو رقم الموبايل"
        aria-label="دوّر بالاسم أو رقم الموبايل"
        value={props.search}
        onChange={(e) => props.onSearch(e.target.value)}
      />
      <span className="t-count">{q ? `${num(rows.length)} من ${num(props.rows.length)}` : `${num(props.rows.length)} طالب`}</span>
      <button className="t-excel" title={props.rows.length === 0 ? 'مفيش طلبة ينزلوا في ملف' : 'كل الطلبة، مرتبين بنقاط الأسبوع'} disabled={props.busy || props.rows.length === 0} onClick={props.onExcel}>
        تنزيل Excel
      </button>
      </div>
      {props.notice && <p className="t-note t-unset">{props.notice}</p>}
      {unset > 0 && <p className="t-note t-unset">{num(unset)} منهم لسه ما اختاروش سنتهم في اللعبة، ومحسوبين هنا مؤقتًا.</p>}
      {rows.length === 0 ? (
        <p className="t-empty">{q ? 'مفيش طالب بالاسم أو الرقم ده.' : `لسه محدش من طلبة ${GRADES[props.grade]} اتسجل.`}</p>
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
                  <td>
                    <div className="t-name">
                      {r.name}
                      <button disabled={props.busy} aria-label={`صحّح سنة ${r.name}`} onClick={() => props.onFixGrade(r)}>
                        صحّح السنة
                      </button>
                    </div>
                  </td>
                  <td>
                    <a dir="ltr" href={`tel:${r.phone}`}>{r.phone}</a>
                  </td>
                  <td className="t-score">{r.week_best ? num(r.week_best) : '-'}</td>
                  <td>{num(r.best_ever)}</td>
                  <td>{num(r.rounds)}</td>
                  <td className="t-time">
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
