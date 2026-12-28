// السنتين: كل سنة ليها منهجها وأسئلتها وترتيبها. الطالب بيختار مرة واحدة، والسيرفر بيرفض أسئلة سنة تانية.
import { UNIT } from './questions'

export type Grade = 'bac2' | 'sec3'

export interface UnitInfo {
  /** لازم يبدأ بالسنة (hg_start_round بيتأكد) */
  id: string
  grade: string
  name: string
  title: string
}

/** العالم المفتوح لكل سنة */
export const UNITS: Record<Grade, UnitInfo> = {
  bac2: UNIT,
  sec3: {
    id: 'sec3-c1',
    grade: 'تالتة ثانوي',
    name: 'الفصل الأول',
    title: 'الحملة الفرنسية على مصر والشام',
  },
}
export const GRADES: Grade[] = ['bac2', 'sec3']
export const toGrade = (g: unknown): Grade => (g === 'sec3' ? 'sec3' : 'bac2')

/**
 * اختيار السنة ظاهر في التجربة بس. ما يتفتحش للطلبة غير لما المستخدم يوافق على نزول تالتة،
 * وبعد ما supabase/schema.sql يتشغّل: ساعتها VITE_SEC3=1 في إعدادات Vercel.
 */
export const GRADE_CHOICE = import.meta.env.DEV || import.meta.env.VITE_SEC3 === '1'
