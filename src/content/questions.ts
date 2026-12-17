// بنك أسئلة الوحدة الأولى لتانية بكالوريا.
// ⚠ الأسئلة الحالية تجريبية فقط لاختبار سير اللعبة (كل سؤال يقول لك الإجابة).
// الأسئلة الحقيقية يزوّدنا بها المستر، وتتحط هنا بنفس الشكل (أو من قاعدة البيانات لاحقًا).

export type Level = 'easy' | 'medium' | 'hard'

export interface Question {
  /** معرّف ثابت لا يتغير (عليه يتسجل إن الطالب شاف السؤال) */
  id: string
  text: string
  /** أربعة اختيارات؛ اللعبة تلخبط ترتيبها كل مرة */
  choices: [string, string, string, string]
  /** رقم الإجابة الصحيحة داخل choices */
  correct: number
  level: Level
}

export const UNIT = {
  id: 'bac2-u1',
  grade: 'تانية بكالوريا',
  name: 'الوحدة الأولى',
  title: 'مصر بين الماضي والحاضر',
}

// الجولة: 20 سؤالًا بالترتيب: 4 سهلة (الصبح)، 4 متوسطة (العصر)، 12 صعبة (6 المغرب + 6 الليل)
// لازم يفضل مطابق لحدود المراحل في STAGES (Game.ts)
export const ROUND_PLAN: Array<[Level, number]> = [
  ['easy', 4],
  ['medium', 4],
  ['hard', 12],
]

const SETS: Array<[string, string, string, string]> = [
  ['القاهرة', 'الإسكندرية', 'أسوان', 'دمياط'],
  ['النيل', 'الفرات', 'دجلة', 'الأردن'],
  ['الأحمر', 'الأخضر', 'الأزرق', 'الأصفر'],
  ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء'],
  ['الشمس', 'القمر', 'النجمة', 'السحابة'],
  ['القلم', 'الكتاب', 'الكراسة', 'المسطرة'],
]
const LEVEL_NAME: Record<Level, string> = { easy: 'سهل', medium: 'متوسط', hard: 'صعب' }
const num = (n: number): string => n.toLocaleString('en-US')

function samples(level: Level, count: number): Question[] {
  const out: Question[] = []
  for (let i = 0; i < count; i++) {
    const choices = SETS[(i + level.length) % SETS.length]
    const correct = (i * 7 + level.length) % 4
    out.push({
      id: `sample-${level}-${i + 1}`,
      text: `سؤال تجريبي (${LEVEL_NAME[level]} ${num(i + 1)}): اختار «${choices[correct]}».`,
      choices,
      correct,
      level,
    })
  }
  return out
}

export const QUESTIONS: Question[] = [...samples('easy', 15), ...samples('medium', 18), ...samples('hard', 27)]
