// تسجيل أخطاء اللعبة على موبايلات الطلبة في جدول client_errors على Supabase (hg_log_error).
// بنبعت الرسالة ومكانها ونوع الموبايل ورقم النسخة بس: من غير رقم الموبايل ولا الاسم.
// كل خطأ بيتبعت مرة واحدة في الجلسة، وبحد أقصى 8 في الجلسة.
import { buildId } from './update'

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const sent = new Set<string>()
const MAX_PER_SESSION = 8

export function logError(msg: string, place = ''): void {
  if (import.meta.env.DEV) console.warn('[logError]', msg, place)
  if (!URL_ || !KEY_ || buildId() === 'dev') return
  const key = msg + '|' + place
  if (sent.has(key) || sent.size >= MAX_PER_SESSION) return
  sent.add(key)
  try {
    void fetch(`${URL_}/rest/v1/rpc/hg_log_error`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: KEY_, Authorization: `Bearer ${KEY_}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_msg: msg.slice(0, 500),
        p_place: place.slice(0, 300),
        p_ua: navigator.userAgent.slice(0, 200),
        p_ver: buildId(),
      }),
    }).catch(() => {
      // من غير نت: مش مهم
    })
  } catch {
    // مش مهم
  }
}

/** بيسمع لأي خطأ ما اتمسكش في الصفحة (مرة واحدة عند التشغيل) */
export function installErrorLogging(): void {
  window.addEventListener('error', (e) => {
    // أخطاء تحميل الصور والملفات مش بتوصل هنا (مش بتطلع لـ window)، دي أخطاء كود بس
    const where = e.filename ? `${e.filename.split('/').pop()}:${e.lineno}:${e.colno}` : ''
    logError(String(e.message || e.error || 'error'), where)
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string; stack?: string } | undefined
    const msg = r?.message ?? String(r)
    // النت فاصل مش خطأ في اللعبة
    if (/Failed to fetch|NetworkError|Load failed|aborted/i.test(msg)) return
    logError('promise: ' + msg, (r?.stack ?? '').split('\n')[1]?.trim() ?? '')
  })
  // كارت الشاشة فقد السياق (بيحصل على الموبايلات الضعيفة أو لما الذاكرة تخلص): مهم نعرفه
  document.addEventListener(
    'webglcontextlost',
    () => logError('webgl context lost', `${innerWidth}x${innerHeight}@${devicePixelRatio}`),
    true,
  )
}
