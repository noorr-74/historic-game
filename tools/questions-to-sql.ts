// بيحوّل بنك الأسئلة (src/content/questions.ts) لملف SQL يتشغّل في Supabase.
// السؤال الموجود بنفس المعرّف بيتحدّث، والأسئلة اللي اتشالت من البنك بتتقفل (active = false) من غير ما تتمسح.
// التشغيل: node tools/questions-to-sql.ts > supabase/questions.sql
import { UNIT } from '../src/content/questions.ts'
import { QUESTIONS } from '../src/content/question-bank.ts'

const q = (s: string): string => "'" + s.replace(/'/g, "''") + "'"
const rows = QUESTIONS.map(
  (x) =>
    `  (${q(x.id)}, ${q(UNIT.id)}, ${q(x.level)}, ${q(x.text)}, array[${x.choices.map(q).join(', ')}], ${x.correct})`,
)
const ids = QUESTIONS.map((x) => q(x.id)).join(', ')

console.log(`-- اتولّد من src/content/questions.ts (${QUESTIONS.length} سؤال) بـ tools/questions-to-sql.ts
insert into questions (id, unit, level, text, choices, correct) values
${rows.join(',\n')}
on conflict (id) do update set
  unit = excluded.unit, level = excluded.level, text = excluded.text,
  choices = excluded.choices, correct = excluded.correct, active = true;

update questions set active = false where unit = ${q(UNIT.id)} and id not in (${ids});
`)
