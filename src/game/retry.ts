// تحميل ملف مع إعادة المحاولة: لو النت قطع لحظة نجرّب مرتين كمان (بعد ثانية، وبعدها 3 ثواني).
// لو التلات محاولات فشلوا بيرجع آخر خطأ، واللعبة بتكمّل بالشكل البديل زي الأول.
const WAITS_MS = [1000, 3000]

export async function withRetry<T>(load: () => Promise<T>): Promise<T> {
  for (const wait of WAITS_MS) {
    try {
      return await load()
    } catch (e) {
      console.warn(`load failed, retrying in ${wait}ms`, e)
      await new Promise((r) => setTimeout(r, wait))
    }
  }
  return load()
}
