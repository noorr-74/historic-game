// لوحة المستر: أعلى 3 طلبة لكل سنة في الأسبوع (الاسم والموبايل والنقاط ووقت الجولة) وتنزيلهم Excel.
// محمية بكلمة سر بتتعمل من SQL Editor (hg_admin_set_teacher_password)، والتحقق منها على السيرفر.
import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './teacher.css'

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const PW_KEY = 'hg.teacher.pw'

const GRADES: Record<string, string> = { bac2: 'تانية بكالوريا', sec3: 'تالتة ثانوي' }
const gradeName = (g: string): string => GRADES[g] ?? g

interface TopRow {
  grade: string
  rank: number
  name: string
  phone: string
  score: number
  at: string
}
interface Report {
  week_start: string
  current_week: string
  weeks: string[]
  players: Record<string, number>
  students_total: number
  top: TopRow[]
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
  return `السبت ${fmtDay(start)} ← الجمعة ${fmtDay(end)}`
}
const fmtTime = (ts: string): string =>
  new Date(ts).toLocaleString('en-GB', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
const num = (n: number): string => n.toLocaleString('en-US')
const MEDALS = ['🥇', '🥈', '🥉']

async function downloadExcel(r: Report): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const head = ['السنة', 'المركز', 'الاسم', 'رقم الموبايل', 'النقاط', 'وقت الجولة'].map((value) => ({
    value,
    fontWeight: 'bold' as const,
  }))
  const rows = r.top.map((t) => [
    { value: gradeName(t.grade) },
    { value: t.rank },
    { value: t.name },
    { value: t.phone },
    { value: t.score },
    { value: fmtTime(t.at) },
  ])
  await writeXlsxFile([head, ...rows], {
    sheet: 'أعلى 3',
    rightToLeft: true,
    columns: [{ width: 16 }, { width: 8 }, { width: 20 }, { width: 16 }, { width: 10 }, { width: 22 }],
  }).toFile(`الأوائل ${r.week_start}.xlsx`)
}

function Panel() {
  const [pw, setPw] = useState(() => sessionStorage.getItem(PW_KEY) ?? '')
  const [typed, setTyped] = useState('')
  const [week, setWeek] = useState<string | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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
      </header>

      <div className="t-card t-bar">
        <label htmlFor="week">الأسبوع</label>
        <select id="week" value={report.week_start} onChange={(e) => setWeek(e.target.value)} disabled={busy}>
          {weeks.map((w) => (
            <option key={w} value={w}>
              {weekLabel(w)}
              {w === report.current_week ? ' (الأسبوع ده)' : ''}
            </option>
          ))}
        </select>
        <div className="t-stats">
          <span>👥 الطلبة المسجلين: {num(report.students_total)}</span>
          {grades.map((g) => (
            <span key={g}>
              🎮 لعبوا الأسبوع ده ({gradeName(g)}): {num(report.players[g] ?? 0)}
            </span>
          ))}
        </div>
      </div>

      {grades.map((g) => {
        const rows = report.top.filter((t) => t.grade === g)
        return (
          <div key={g} className="t-card">
            <h2>أعلى 3: {gradeName(g)}</h2>
            {rows.length === 0 ? (
              <p className="t-empty">لسه محدش لعب الأسبوع ده.</p>
            ) : (
              <table className="t-table">
                <thead>
                  <tr>
                    <th />
                    <th>الاسم</th>
                    <th>الموبايل</th>
                    <th>النقاط</th>
                    <th>وقت الجولة</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.rank}>
                      <td className="t-medal">{MEDALS[t.rank - 1] ?? t.rank}</td>
                      <td>{t.name}</td>
                      <td dir="ltr">
                        <a href={`tel:${t.phone}`}>{t.phone}</a>
                      </td>
                      <td className="t-score">{num(t.score)}</td>
                      <td dir="ltr" className="t-time">
                        {fmtTime(t.at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )
      })}

      {error && <p className="t-error">{error}</p>}
      <button className="t-excel" disabled={busy || report.top.length === 0} onClick={() => void downloadExcel(report)}>
        ⬇ تنزيل Excel
      </button>
      <p className="t-note">عند التعادل في النقاط، الأسبق هو الأعلى. الأسبوع من السبت للجمعة بتوقيت القاهرة.</p>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Panel />)
