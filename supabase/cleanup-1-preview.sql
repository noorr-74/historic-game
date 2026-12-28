-- معاينة بس: ما بتمسحش ولا بتغيّر أي حاجة. بتوري مين هيتمسح ومين هيفضل لو cleanup-2-delete.sql اتشغّل.
-- البداية الحقيقية: السبت 26 ديسمبر 2026 (بتوقيت القاهرة).
with s as (
  select st.name, st.phone, st.created_at,
         (select max(r.started_at) from rounds r where r.student_id = st.id) last_play,
         (select count(*) from rounds r where r.student_id = st.id and hg_week_start(r.started_at) < date '2026-12-26') old_rounds,
         hg_week_start(st.created_at) < date '2026-12-26'
           and not exists (select 1 from rounds r where r.student_id = st.id and hg_week_start(r.started_at) >= date '2026-12-26') gone
  from students st
)
select case when gone then 'هيتمسح' when old_rounds > 0 then 'هيفضل، وجولاته القديمة هتتمسح' else 'هيفضل' end as "الحالة",
       count(*) over (partition by gone) as "عدد الحالة",
       name as "الاسم", phone as "الموبايل",
       (created_at at time zone 'Africa/Cairo')::date as "اتسجل",
       (last_play at time zone 'Africa/Cairo')::date as "آخر لعب",
       old_rounds as "جولات قديمة"
from s order by gone desc, old_rounds > 0 desc, created_at;
