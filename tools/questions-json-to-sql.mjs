// بيحوّل ملف أسئلة وحدة (handoff/units/<الوحدة>/questions.json) لملف SQL يتشغّل في Supabase، بنفس شكل tools/questions-to-sql.ts.
// ينفع يتشغّل أكتر من مرة: السؤال الموجود بيتحدّث، واللي اتشال من الملف بيتقفل (active = false) في الوحدة دي بس.
// السؤال اللي عليه "hold": true (مستني رد المستر) بيدخل القاعدة مقفول، وبيتفتح لما العلامة تتشال ويتشغّل الملف تاني.
// التشغيل: node tools/questions-json-to-sql.mjs handoff/units/sec3-c1/questions.json > supabase/questions-sec3-c1.sql
import { readFileSync } from 'node:fs'

const [file, unitArg] = process.argv.slice(2)
const list = JSON.parse(readFileSync(file, 'utf8'))
const unit = unitArg ?? list[0].unit
const bad = list.filter(
  (x) =>
    (x.unit ?? unit) !== unit || !['easy', 'medium', 'hard'].includes(x.level) || new Set(x.choices).size !== 4 ||
    x.choices.length !== 4 || !Number.isInteger(x.correct) || x.correct < 0 || x.correct > 3,
)
if (!unit || bad.length || new Set(list.map((x) => x.id)).size !== list.length) {
  console.error('أسئلة ناقصة أو غلط:', bad.map((x) => x.id).join(', ') || 'معرّف مكرر أو وحدة ناقصة')
  process.exit(1)
}

const held = list.filter((x) => x.hold)
const live = list.filter((x) => !x.hold)

const q = (s) => "'" + s.replace(/'/g, "''") + "'"
const rows = list.map(
  (x) => `  (${q(x.id)}, ${q(unit)}, ${q(x.level)}, ${q(x.text)}, array[${x.choices.map(q).join(', ')}], ${x.correct})`,
)
console.log(`-- اتولّد من ${file.replace(/\\/g, '/')} (${list.length} سؤال) بـ tools/questions-json-to-sql.mjs${held.length ? `\n-- مقفول لحد رد المستر (${held.length}): ${held.map((x) => x.id).join(', ')}` : ''}
insert into questions (id, unit, level, text, choices, correct) values
${rows.join(',\n')}
on conflict (id) do update set
  unit = excluded.unit, level = excluded.level, text = excluded.text,
  choices = excluded.choices, correct = excluded.correct, active = true;

update questions set active = false where unit = ${q(unit)} and id not in (${live.map((x) => q(x.id)).join(', ')});
`)
