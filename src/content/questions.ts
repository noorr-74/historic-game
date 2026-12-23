// بنك أسئلة الوحدة الأولى لتانية بكالوريا.
// أسئلة المستر (20 ديسمبر): 200 سؤال من ملفات الإجابات النموذجية للدروس الأربعة (handoff/units/unit-1/source)،
// حوّلها شات لاختيار من متعدد (أمر 020) وراجعها Claude سؤال سؤال مقابل الملفات. الأصل: handoff/units/unit-1/questions.json
// (فيه كمان الدرس والسطر اللي جت منه الإجابة). لكل درس: 10 سهل، 10 متوسط، 30 صعب.
// على السيرفر: node tools/questions-to-sql.ts > supabase/questions.sql وبعدين يتشغّل في SQL Editor.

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
  // زي ملف المستر (الدرس الأول)
  title: 'مصر بين النشأة والاستمرارية',
}

// الجولة: 20 سؤالًا بالترتيب: 4 سهلة (الصبح)، 4 متوسطة (العصر)، 12 صعبة (6 المغرب + 6 الليل)
// لازم يفضل مطابق لحدود المراحل في STAGES (Game.ts)
export const ROUND_PLAN: Array<[Level, number]> = [
  ['easy', 4],
  ['medium', 4],
  ['hard', 12],
]

// البنك نفسه (بالإجابات) في question-bank.ts: بيدخل نسخة التجربة المحلية بس، وبيتشال من البناء اللي على الموقع (vite.config.ts)
