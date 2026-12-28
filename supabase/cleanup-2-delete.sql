-- مسح طلبة التجربة اللي قبل البداية الحقيقية: السبت 26 ديسمبر 2026 (بتوقيت القاهرة).
-- شغّل cleanup-1-preview.sql الأول وراجع الأسماء.
--   بيتمسح: اللي اتسجل قبل البداية وما لعبش من بعدها، وكل الجولات والنقاط القديمة.
--   بيفضل: أي طالب لعب أو اتسجل من البداية، بحسابه وعملاته ومشترياته.
-- قبل المسح بتتاخد نسخة في backup_before_20261226 (مش متاحة للموبايل). لو أي خطوة فشلت، مفيش حاجة بتتمسح.
begin;

-- لو النسخة موجودة يبقى المسح اتعمل قبل كده، والسطر ده بيوقّف الملف
create schema backup_before_20261226;
revoke all on schema backup_before_20261226 from public, anon, authenticated;
create table backup_before_20261226.students as table students;
create table backup_before_20261226.seen as table seen;
create table backup_before_20261226.rounds as table rounds;
create table backup_before_20261226.answers as table answers;
create table backup_before_20261226.weekly_best as table weekly_best;

-- الجولات والإجابات والنقاط والأسئلة اللي ظهرت بتتمسح مع الطالب (on delete cascade)
delete from students st
where hg_week_start(st.created_at) < date '2026-12-26'
  and not exists (select 1 from rounds r where r.student_id = st.id and hg_week_start(r.started_at) >= date '2026-12-26');

delete from weekly_best where week_start < date '2026-12-26';
delete from rounds where hg_week_start(started_at) < date '2026-12-26';

commit;

select (select count(*) from backup_before_20261226.students) as "الطلبة قبل",
       (select count(*) from students) as "الطلبة دلوقتي",
       (select count(*) from rounds) as "جولات الأسبوع";
