// تحديث تلقائي: بعد كل رفعة، اللي فاتح اللعبة من قبلها بيفضل على النسخة القديمة لحد ما يعمل Refresh.
// هنا بنقارن رقم نسختنا برقم النسخة اللي على الموقع (version.json، بيتعمل في البناء: vite.config.ts)،
// ولو فيه أحدث بنعمل reload. بيتنادى من شاشة البداية بس، عمره ما بيقطع جولة.
declare const __BUILD_ID__: string

const RELOADED_KEY = 'hg.reloadedFor'

/** لو فيه نسخة أحدث على الموقع يعمل reload ويرجّع true. مرة واحدة بس لكل نسخة (عشان ما يلفّش لو الكاش اتأخر) */
export async function reloadIfNewer(): Promise<boolean> {
  if (__BUILD_ID__ === 'dev') return false
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return false
    const { v } = (await res.json()) as { v?: string }
    if (!v || v === __BUILD_ID__) return false
    if (sessionStorage.getItem(RELOADED_KEY) === v) return false
    sessionStorage.setItem(RELOADED_KEY, v)
    location.reload()
    return true
  } catch {
    // من غير نت أو تصفح خاص: نكمل بالنسخة اللي معانا
    return false
  }
}

export const buildId = (): string => __BUILD_ID__
