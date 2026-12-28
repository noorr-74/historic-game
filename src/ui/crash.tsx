// شاشات "اللعبة مش قادرة تفتح": الطالب عمره ما يشوف صفحة فاضية.
import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import { logError } from '../errors'

const ua = navigator.userAgent
const android = /Android/i.test(ua)
const ios = /iPhone|iPad|iPod/i.test(ua)
/** اللعبة مفتوحة من جوه تطبيق (فيسبوك، انستجرام، ماسنجر…) مش من متصفح */
const inApp = /; wv\)|FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Snapchat|Line\/|WhatsApp/i.test(ua)
/** فاتحها من كروم نفسه: زرار "افتحها في كروم" مالوش لازمة */
const chrome = !inApp && /Chrome\//.test(ua) && !/SamsungBrowser|OPR\/|MiuiBrowser|HeyTap|UCBrowser|EdgA|Vivo|Huawei/i.test(ua)

const openInChrome = (): void => {
  location.href = `intent://${location.host}/#Intent;scheme=https;package=com.android.chrome;end`
}

/**
 * wait: المتصفح رافض دلوقتي وبنحاول تاني لوحدنا. help: عدّى وقت ولسه رافض، والمحاولات مكمّلة.
 * old: المتصفح قديم وما يقدرش يشغّل اللعبة أصلًا.
 */
export function NoGraphics({ state }: { state: 'wait' | 'help' | 'old' }) {
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    void navigator.clipboard?.writeText(location.origin).then(() => setCopied(true), () => undefined)
  }
  return (
    <div className="overlay pause-screen no-graphics" onPointerDown={(e) => e.stopPropagation()}>
      {state === 'wait' ? (
        <>
          <h2>ثانية واحدة..</h2>
          <p>بنجهّز الصورة على موبايلك</p>
        </>
      ) : (
        <>
          <h2>{state === 'old' ? 'المتصفح ده قديم' : 'موبايلك مشغول شوية'}</h2>
          <p>
            {state === 'old'
              ? ios
                ? 'حدّث الأيفون من الإعدادات، أو افتح اللعبة من موبايل تاني.'
                : 'حدّث كروم من المتجر، وافتح اللعبة منه.'
              : 'اقفل التطبيقات التانية المفتوحة واستنى شوية. اللعبة هتفتح لوحدها.'}
          </p>
          {inApp && ios && <p>ولو ما فتحتش، انسخ الرابط وافتحه من سفاري.</p>}
          {android && (state === 'old' || !chrome) && <button onClick={openInChrome}>افتحها في كروم</button>}
          {!android && <button onClick={copy}>{copied ? 'اتنسخ' : 'انسخ الرابط'}</button>}
        </>
      )}
    </div>
  )
}

/** أي خطأ في الكود وقّع الصفحة: رسالة وزرار بدل شاشة فاضية */
export class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }
  static getDerivedStateFromError(): { crashed: boolean } {
    return { crashed: true }
  }
  componentDidCatch(e: unknown, info: ErrorInfo): void {
    const err = e as { message?: string; stack?: string } | undefined
    // أول كام سطر من المكان من غير عنوان الموقع، وفين في الواجهة
    const short = (s: string | null | undefined, n: number): string =>
      (s ?? '').replaceAll(location.origin + '/assets/', '').split('\n').map((l) => l.trim()).filter((l) => /:\d+/.test(l)).slice(0, n).join(' < ')
    logError('crash: ' + (err?.message ?? String(e)), `${short(err?.stack, 4)} ## ${short(info.componentStack, 2)}`)
  }
  render(): ReactNode {
    if (!this.state.crashed) return this.props.children
    return (
      <div className="overlay pause-screen no-graphics">
        <h2>حصلت مشكلة</h2>
        <p>افتح اللعبة تاني وهتشتغل. نقاطك وعملاتك محفوظة.</p>
        <button onClick={() => location.reload()}>افتح اللعبة تاني</button>
      </div>
    )
  }
}
