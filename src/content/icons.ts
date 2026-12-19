// أيقونات الطلبة: شخصيات تاريخية كرتونية (أمر 016، الأصل في design/proposals/icons).
// المعرّف هو اللي بيتحفظ في قاعدة البيانات؛ ما يتغيرش بعد ما الطلبة يختاروه.
export const ICONS: Array<{ id: string; name: string }> = [
  { id: 'muhammad-ali', name: 'محمد علي' },
  { id: 'ibrahim-pasha', name: 'إبراهيم باشا' },
  { id: 'ismail', name: 'الخديوي إسماعيل' },
  { id: 'orabi', name: 'أحمد عرابي' },
  { id: 'saad-zaghloul', name: 'سعد زغلول' },
  { id: 'mostafa-kamel', name: 'مصطفى كامل' },
  { id: 'huda-shaarawi', name: 'هدى شعراوي' },
  { id: 'tahtawi', name: 'رفاعة الطهطاوي' },
  { id: 'nefertiti', name: 'نفرتيتي' },
  { id: 'ramses', name: 'رمسيس التاني' },
  { id: 'salah-eldin', name: 'صلاح الدين' },
  { id: 'shagaret-eldorr', name: 'شجرة الدر' },
]
export const iconUrl = (id: string): string => `${import.meta.env.BASE_URL}assets/icons/${id}.webp`
export const isIcon = (id: string | null | undefined): id is string => !!id && ICONS.some((i) => i.id === id)
