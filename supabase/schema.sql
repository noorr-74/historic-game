-- لعبة التاريخ: قاعدة البيانات (Supabase / Postgres)
-- بيتشغّل مرة واحدة في SQL Editor. آمن لو اتشغّل تاني (بيعيد تعريف الدوال بس).
--
-- الفكرة: الموبايل (المفتاح العام anon) ما يقدرش يقرا أو يكتب في أي جدول مباشرة.
-- كل حاجة بتعدي من دوال hg_* على السيرفر، فالإجابة الصح ما بتنزلش على الموبايل
-- قبل ما الطالب يجاوب، والنقاط ووقت الإجابة بيتحسبوا هنا مش على الجهاز.

create extension if not exists pgcrypto with schema extensions;

-- ---------- الجداول ----------
create table if not exists app_config (
  key text primary key,
  value text not null
);

create table if not exists students (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^01[0125][0-9]{8}$'),
  name text not null check (char_length(name) between 2 and 20),
  grade text not null default 'bac2',
  icon text,
  -- مفتاح الجلسة اللي بيتحفظ على الموبايل بعد الدخول
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists questions (
  id text primary key,
  unit text not null,
  level text not null check (level in ('easy', 'medium', 'hard')),
  text text not null,
  choices text[] not null check (array_length(choices, 1) = 4),
  correct int not null check (correct between 0 and 3),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- الأسئلة اللي ظهرت للطالب (ما تتكررش لحد ما أسئلة مستواها تخلص)
create table if not exists seen (
  student_id uuid not null references students on delete cascade,
  question_id text not null references questions on delete cascade,
  primary key (student_id, question_id)
);

create table if not exists rounds (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students on delete cascade,
  unit text not null,
  grade text not null,
  question_ids text[] not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int not null default 0,
  correct int not null default 0,
  answered int not null default 0,
  won boolean
);
create index if not exists rounds_student on rounds (student_id, started_at desc);

create table if not exists answers (
  round_id uuid not null references rounds on delete cascade,
  idx int not null,
  question_id text not null references questions,
  shown_at timestamptz not null,
  answered_at timestamptz,
  chosen int,
  ok boolean,
  points int,
  primary key (round_id, idx)
);

-- أعلى نقاط للطالب في جولة واحدة في كل أسبوع (السبت للجمعة بتوقيت القاهرة)
create table if not exists weekly_best (
  student_id uuid not null references students on delete cascade,
  grade text not null,
  week_start date not null,
  score int not null,
  achieved_at timestamptz not null,
  round_id uuid references rounds on delete set null,
  primary key (student_id, week_start)
);
create index if not exists weekly_best_board on weekly_best (grade, week_start, score desc, achieved_at);

-- المحفظة والمحل (20 ديسمبر): العملات بتتجمع من الجولات وبتشتري حاجات شكلية بس (مالهاش دعوة بالنقاط)
alter table students add column if not exists coins int not null default 0;
alter table students add column if not exists owned text[] not null default '{}';
-- اللي لابسه دلوقتي: {"fez": "fez-red", "trail": "trail-stars", "frame": "frame-gold"}
alter table students add column if not exists equipped jsonb not null default '{}';
alter table rounds add column if not exists coins int not null default 0;

-- أخطاء اللعبة على موبايلات الطلبة (20 ديسمبر): الرسالة ونوع الموبايل ورقم النسخة بس، من غير رقم ولا اسم.
-- بنقراها من SQL Editor: select * from client_errors order by at desc limit 50;
create table if not exists client_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  msg text not null,
  place text,
  ua text,
  ver text
);
create index if not exists client_errors_at on client_errors (at desc);

-- السنتين (28 ديسمبر): الطالب بيختار سنته مرة واحدة. grade_set = false يعني لسه ما اختارش (كل اللي اتسجلوا قبل تالتة)،
-- وقيمة grade ساعتها bac2 مؤقتًا. bac2 = تانية بكالوريا، sec3 = تالتة ثانوي.
alter table students add column if not exists grade_set boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'students_grade_ok') then
    alter table students add constraint students_grade_ok check (grade in ('bac2', 'sec3'));
  end if;
  -- أعلى نقاط الأسبوع بقت لكل سنة لوحدها: لو سنة الطالب اتغيرت، نقاط السنة القديمة ما تدخلش في الجديدة
  if (select array_length(conkey, 1) from pg_constraint where conname = 'weekly_best_pkey') = 2 then
    alter table weekly_best drop constraint weekly_best_pkey;
    alter table weekly_best add constraint weekly_best_pkey primary key (student_id, grade, week_start);
  end if;
end $$;

alter table app_config enable row level security;
alter table client_errors enable row level security;
alter table students enable row level security;
alter table questions enable row level security;
alter table seen enable row level security;
alter table rounds enable row level security;
alter table answers enable row level security;
alter table weekly_best enable row level security;

-- ---------- دوال مساعدة (مش متاحة للموبايل) ----------
-- أول يوم في الأسبوع (السبت) بتوقيت القاهرة
create or replace function hg_week_start(ts timestamptz) returns date
language sql stable set search_path = public as $$
  select (ts at time zone 'Africa/Cairo')::date
       - ((extract(dow from (ts at time zone 'Africa/Cairo'))::int + 1) % 7)
$$;

create or replace function hg_student(p_token uuid) returns students
language plpgsql stable security definer set search_path = public as $$
declare s students;
begin
  select * into s from students where token = p_token;
  if not found then raise exception 'no_account'; end if;
  return s;
end $$;

-- ترتيب الطالب في أسبوع (0 لو مالوش نقاط)؛ عند التعادل الأسبق أعلى
create or replace function hg_rank(p_student uuid, p_grade text, p_week date) returns int
language plpgsql stable security definer set search_path = public as $$
declare me weekly_best;
begin
  select * into me from weekly_best where student_id = p_student and week_start = p_week and grade = p_grade;
  if not found then return 0; end if;
  -- st.grade: طالب اتنقل لسنة تانية ما يتحسبش في ترتيب سنته القديمة
  return 1 + (select count(*)::int from weekly_best o join students st on st.id = o.student_id and st.grade = o.grade
    where o.grade = me.grade and o.week_start = me.week_start
      and (o.score > me.score or (o.score = me.score and o.achieved_at < me.achieved_at)));
end $$;

create or replace function hg_account_json(s students) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'token', s.token, 'name', s.name, 'icon', s.icon, 'grade', s.grade, 'grade_set', s.grade_set,
    'best', coalesce((select score from weekly_best where student_id = s.id and grade = s.grade and week_start = hg_week_start(now())), 0),
    'coins', s.coins, 'owned', to_jsonb(s.owned), 'equipped', s.equipped
  )
$$;

-- ---------- الحساب ----------
create or replace function hg_login(p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  select * into s from students where phone = trim(p_phone);
  if not found then return null; end if;
  return hg_account_json(s);
end $$;

-- p_icon = معرّف الأيقونة (src/content/icons.ts)
-- p_grade = السنة اللي اختارها (null من نسخة قديمة من اللعبة: بيتسأل بعدين)
drop function if exists hg_register(text, text);
drop function if exists hg_register(text, text, text);
create or replace function hg_register(p_phone text, p_name text, p_icon text default null, p_grade text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  if trim(p_phone) !~ '^01[0125][0-9]{8}$' then raise exception 'bad_phone'; end if;
  if char_length(trim(p_name)) not between 2 and 20 then raise exception 'bad_name'; end if;
  if p_icon is not null and p_icon !~ '^[a-z-]{2,30}$' then raise exception 'bad_icon'; end if;
  if p_grade is not null and p_grade not in ('bac2', 'sec3') then raise exception 'bad_grade'; end if;
  insert into students (phone, name, icon, grade, grade_set)
    values (trim(p_phone), trim(p_name), p_icon, coalesce(p_grade, 'bac2'), p_grade is not null)
    on conflict (phone) do nothing;
  select * into s from students where phone = trim(p_phone);
  return hg_account_json(s);
end $$;

-- الطالب القديم بيختار سنته مرة واحدة بس. بعدها أي طلب بيرجّع الحساب زي ما هو (التصحيح من لوحة المستر).
create or replace function hg_set_grade(p_token uuid, p_grade text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  if p_grade is null or p_grade not in ('bac2', 'sec3') then raise exception 'bad_grade'; end if;
  update students set grade = p_grade, grade_set = true where token = p_token and not grade_set;
  s := hg_student(p_token);
  return hg_account_json(s);
end $$;

-- تغيير الأيقونة بعد التسجيل
create or replace function hg_set_icon(p_token uuid, p_icon text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  if p_icon !~ '^[a-z-]{2,30}$' then raise exception 'bad_icon'; end if;
  update students set icon = p_icon where token = p_token returning * into s;
  if not found then raise exception 'no_account'; end if;
  return hg_account_json(s);
end $$;

create or replace function hg_me(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  select * into s from students where token = p_token;
  if not found then return null; end if;
  return hg_account_json(s);
end $$;

-- ---------- الجولة ----------
-- 20 سؤال بالترتيب: 4 سهل، 4 متوسط، 12 صعب. من غير الإجابة الصح.
create or replace function hg_start_round(p_token uuid, p_unit text default 'bac2-u1') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s students;
  plan record;
  picked text[];
  more text[];
  ids text[] := '{}';
  rid uuid;
  qs jsonb;
begin
  s := hg_student(p_token);
  -- كل سنة بتاخد أسئلة منهجها بس (اسم الوحدة بيبدأ بالسنة: bac2-u1 ، sec3-c1)
  if split_part(p_unit, '-', 1) <> s.grade then raise exception 'wrong_grade'; end if;
  for plan in select * from (values (1, 'easy', 4), (2, 'medium', 4), (3, 'hard', 12)) v(o, lvl, cnt) order by o loop
    select coalesce(array_agg(id), '{}') into picked from (
      select q.id from questions q
      where q.unit = p_unit and q.level = plan.lvl and q.active
        and not exists (select 1 from seen x where x.student_id = s.id and x.question_id = q.id)
      order by random() limit plan.cnt
    ) t;
    if coalesce(array_length(picked, 1), 0) < plan.cnt then
      -- البنك خلص للمستوى ده: دورة جديدة، ونكمّل من الباقي
      delete from seen x using questions q
      where x.student_id = s.id and x.question_id = q.id and q.unit = p_unit and q.level = plan.lvl;
      select coalesce(array_agg(id), '{}') into more from (
        select q.id from questions q
        where q.unit = p_unit and q.level = plan.lvl and q.active and not (q.id = any (picked))
        order by random() limit plan.cnt - coalesce(array_length(picked, 1), 0)
      ) t;
      picked := picked || more;
    end if;
    ids := ids || picked;
  end loop;
  if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'no_questions'; end if;

  insert into rounds (student_id, unit, grade, question_ids) values (s.id, p_unit, s.grade, ids) returning id into rid;
  select jsonb_agg(jsonb_build_object('id', q.id, 'text', q.text, 'choices', to_jsonb(q.choices), 'level', q.level) order by o.n)
    into qs
  from unnest(ids) with ordinality o(id, n) join questions q on q.id = o.id;
  return jsonb_build_object('round', rid, 'questions', qs);
end $$;

-- السؤال ظهر على الشاشة: من هنا بيبدأ عدّ وقت الإجابة، ويتسجل إن الطالب شافه
create or replace function hg_show(p_token uuid, p_round uuid, p_idx int) returns boolean
language plpgsql security definer set search_path = public as $$
declare s students; r rounds; qid text;
begin
  s := hg_student(p_token);
  select * into r from rounds where id = p_round and student_id = s.id and finished_at is null;
  if not found then raise exception 'no_round'; end if;
  qid := r.question_ids[p_idx + 1];
  if qid is null then raise exception 'bad_index'; end if;
  insert into answers (round_id, idx, question_id, shown_at) values (p_round, p_idx, qid, clock_timestamp())
    on conflict do nothing;
  insert into seen (student_id, question_id) values (s.id, qid) on conflict do nothing;
  return true;
end $$;

-- الإجابة (p_choice = رقم الاختيار في ترتيبه الأصلي، أو null لو الوقت خلص).
-- أول إجابة بس اللي بتتحسب. النقاط: 100 + لحد 50 على السرعة (كاملة في ثانيتين، وصفر عند 20 ثانية).
create or replace function hg_answer(p_token uuid, p_round uuid, p_idx int, p_choice int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students; a answers; c int; secs numeric; v_ok boolean; v_pts int;
begin
  s := hg_student(p_token);
  perform 1 from rounds where id = p_round and student_id = s.id and finished_at is null;
  if not found then raise exception 'no_round'; end if;
  select * into a from answers where round_id = p_round and idx = p_idx for update;
  if not found then raise exception 'not_shown'; end if;
  select correct into c from questions where id = a.question_id;
  if a.answered_at is null then
    -- نطرح ربع ثانية تقريبًا وقت النت في الطلبين
    secs := greatest(0, extract(epoch from clock_timestamp() - a.shown_at) - 0.25);
    v_ok := p_choice is not null and p_choice = c and secs <= 32;
    v_pts := case when v_ok then 100 + round(50 * greatest(0, least(1, (20 - secs) / 18)))::int else 0 end;
    update answers set answered_at = clock_timestamp(), chosen = p_choice, ok = v_ok, points = v_pts
      where round_id = p_round and idx = p_idx;
  else
    v_ok := a.ok;
    v_pts := a.points;
  end if;
  return jsonb_build_object('ok', v_ok, 'correct', c, 'points', v_pts);
end $$;

-- نهاية الجولة: النقاط من الإجابات المتسجلة بس، وتحديث أعلى نقاط الأسبوع
-- p_coins = العملات اللي اتلمّت في الجولة (بتتعد على الموبايل)، والسيرفر بيقصّها على اللي ممكن يتلم فعلًا في مدة الجولة
drop function if exists hg_finish(uuid, uuid, boolean);
create or replace function hg_finish(p_token uuid, p_round uuid, p_won boolean, p_coins int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students; r rounds; wk date; prev int; rank_before int; v_score int; v_correct int; v_answered int; v_coins int := 0;
begin
  s := hg_student(p_token);
  select * into r from rounds where id = p_round and student_id = s.id for update;
  if not found then raise exception 'no_round'; end if;
  wk := hg_week_start(now());
  -- سنة الجولة نفسها (r.grade)، مش سنة الطالب دلوقتي: ممكن المستر يصححها وهو بيلعب
  prev := coalesce((select score from weekly_best where student_id = s.id and grade = r.grade and week_start = wk), 0);
  rank_before := hg_rank(s.id, r.grade, wk);
  if r.finished_at is null then
    select coalesce(sum(points), 0), count(*) filter (where ok), count(*) filter (where answered_at is not null)
      into v_score, v_correct, v_answered
    from answers where round_id = p_round;
    -- حد أقصى: 4 عملات في الثانية من بداية الجولة، و1500 للجولة
    v_coins := least(greatest(coalesce(p_coins, 0), 0), 1500,
      floor(extract(epoch from (clock_timestamp() - r.started_at)) * 4)::int);
    update rounds set finished_at = clock_timestamp(), score = v_score, correct = v_correct, answered = v_answered, won = p_won,
      coins = v_coins
      where id = p_round;
    update students set coins = coins + v_coins where id = s.id returning * into s;
    if v_score > 0 then
      insert into weekly_best (student_id, grade, week_start, score, achieved_at, round_id)
        values (s.id, r.grade, wk, v_score, clock_timestamp(), p_round)
      on conflict (student_id, grade, week_start) do update
        set score = excluded.score, achieved_at = excluded.achieved_at, round_id = excluded.round_id
        where excluded.score > weekly_best.score;
    end if;
  else
    v_score := r.score;
  end if;
  return jsonb_build_object(
    'score', v_score,
    'best', greatest(prev, v_score),
    'new_best', prev > 0 and v_score > prev,
    'rank', hg_rank(s.id, r.grade, wk),
    'rank_before', rank_before,
    'coins_added', v_coins,
    'wallet', s.coins
  );
end $$;

-- ---------- الترتيب ----------
create or replace function hg_board(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students; wk date; top jsonb; mine weekly_best;
begin
  s := hg_student(p_token);
  wk := hg_week_start(now());
  select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'icon', t.icon, 'frame', t.frame, 'score', t.score, 'me', t.me) order by t.score desc, t.achieved_at), '[]')
    into top
  from (
    select st.name, st.icon, st.equipped->>'frame' as frame, w.score, w.achieved_at, w.student_id = s.id as me
    from weekly_best w join students st on st.id = w.student_id and st.grade = w.grade
    where w.grade = s.grade and w.week_start = wk
    order by w.score desc, w.achieved_at limit 13
  ) t;
  select * into mine from weekly_best where student_id = s.id and grade = s.grade and week_start = wk;
  return jsonb_build_object(
    'top', top,
    'me', case when mine.student_id is null then null
               else jsonb_build_object('rank', hg_rank(s.id, s.grade, wk), 'score', mine.score) end
  );
end $$;

-- ---------- المحل ----------
-- الأسعار هنا بس (المحل في اللعبة بيعرض نفس الأرقام من src/content/shop.ts). null = مش صنف
create or replace function hg_shop_price(p_item text) returns int
language sql immutable as $$
  select case p_item
    when 'fez-red' then 400 when 'fez-black' then 800 when 'fez-green' then 1500 when 'fez-gold' then 3000
    when 'trail-dust' then 600 when 'trail-stars' then 1500 when 'trail-papyrus' then 2500
    when 'frame-silver' then 1000 when 'frame-gold' then 3000 when 'frame-pharaoh' then 4500
  end
$$;

-- يشتري صنف ويلبسه على طول
create or replace function hg_shop_buy(p_token uuid, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students; price int;
begin
  price := hg_shop_price(p_item);
  if price is null then raise exception 'bad_item'; end if;
  select * into s from students where token = p_token for update;
  if not found then raise exception 'no_account'; end if;
  if not (p_item = any(s.owned)) then
    if s.coins < price then raise exception 'not_enough'; end if;
    update students set coins = coins - price, owned = array_append(owned, p_item) where id = s.id returning * into s;
  end if;
  update students set equipped = equipped || jsonb_build_object(split_part(p_item, '-', 1), p_item)
    where id = s.id returning * into s;
  return hg_account_json(s);
end $$;

-- يلبس صنف عنده، أو يقلع (p_item = null) في خانة fez أو trail أو frame
create or replace function hg_shop_equip(p_token uuid, p_slot text, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  if p_slot not in ('fez', 'trail', 'frame') then raise exception 'bad_slot'; end if;
  select * into s from students where token = p_token for update;
  if not found then raise exception 'no_account'; end if;
  if p_item is null then
    update students set equipped = equipped - p_slot where id = s.id returning * into s;
  else
    if split_part(p_item, '-', 1) <> p_slot or not (p_item = any(s.owned)) then raise exception 'not_owned'; end if;
    update students set equipped = equipped || jsonb_build_object(p_slot, p_item) where id = s.id returning * into s;
  end if;
  return hg_account_json(s);
end $$;

-- ---------- تسجيل الأخطاء ----------
-- الموبايل بيكتب بس (ما يقدرش يقرا). كل حقل مقصوص، وحد أقصى 500 خطأ في الساعة عشان محدش يملا الجدول،
-- واللي أقدم من 30 يوم بيتمسح لوحده.
create or replace function hg_log_error(p_msg text, p_place text default null, p_ua text default null, p_ver text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_msg, '') = '' then return; end if;
  if (select count(*) from client_errors where at > now() - interval '1 hour') >= 500 then return; end if;
  insert into client_errors (msg, place, ua, ver)
    values (left(p_msg, 500), left(p_place, 300), left(p_ua, 200), left(p_ver, 40));
  delete from client_errors where at < now() - interval '30 days';
end $$;

-- ---------- لوحة المستر ----------
-- كلمة السر الغلط بتوقّف أي دالة من دوال المستر (بتتنده من جواها بس، مش متاحة للموبايل)
create or replace function hg_teacher_check(p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  select value into h from app_config where key = 'teacher_password';
  if h is null or crypt(coalesce(p_password, ''), h) <> h then
    perform pg_sleep(1);
    raise exception 'wrong_password';
  end if;
end $$;

-- تقرير سنة واحدة (p_grade) في الأسبوع المطلوب (الافتراضي: الأسبوع الحالي). السنتين ما بيختلطوش:
-- الجولات والإجابات بسنة الجولة، والنقاط بسنة النقاط، والطلبة بسنتهم الحالية. الأعطال بس مشتركة.
drop function if exists hg_teacher_report(text, date);
create or replace function hg_teacher_report(p_password text, p_week date default null, p_grade text default 'bac2') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare wk date;
begin
  perform hg_teacher_check(p_password);
  if p_grade is null or p_grade not in ('bac2', 'sec3') then raise exception 'bad_grade'; end if;
  wk := coalesce(p_week, hg_week_start(now()));
  return jsonb_build_object(
    'grade', p_grade,
    'week_start', wk,
    'current_week', hg_week_start(now()),
    'weeks', (select coalesce(jsonb_agg(distinct week_start order by week_start desc), '[]') from weekly_best),
    -- عدد اللي لعبوا في كل سنة، زي ما كان بالظبط: نسخة اللوحة القديمة بتاخده في الرد، فما يتشالش
    'players', (select coalesce(jsonb_object_agg(grade, n), '{}') from (
        select grade, count(*) n from weekly_best where week_start = wk group by grade) p),
    -- عدد أسئلة السنة الشغالة: صفر يعني لسه ما اتضافتش، واللوحة بتقول كده بدل أرقام فاضية
    'questions', (select count(*) from questions where active and split_part(unit, '-', 1) = p_grade),
    'students_total', (select count(*) from students where grade = p_grade),
    -- كل طلبة السنة (كل رقم موبايل مرة واحدة)، الأحدث لعبًا الأول
    'students', (select coalesce(jsonb_agg(jsonb_build_object(
          'name', st.name, 'phone', st.phone, 'grade', st.grade, 'grade_set', st.grade_set, 'joined', st.created_at,
          'rounds', coalesce(r.n, 0), 'last', r.last, 'best_ever', coalesce(r.best, 0),
          -- week_best_at: وقت النقاط، عشان ترتيب Excel عند التعادل يبقى زي «أعلى 3» (الأسبق أعلى)
          'week_best', coalesce(wb.score, 0), 'week_best_at', wb.achieved_at)
          order by r.last desc nulls last, st.created_at desc), '[]')
      from students st
      left join (
        select student_id, count(*) filter (where finished_at is not null) n, max(started_at) last, max(score) best
        from rounds where grade = p_grade group by student_id
      ) r on r.student_id = st.id
      left join weekly_best wb on wb.student_id = st.id and wb.grade = p_grade and wb.week_start = wk
      where st.grade = p_grade),
    -- طالب اتنقل لسنة تانية بيخرج من ترتيب الأسبوع الحالي (زي hg_board)؛ الأسابيع اللي خلصت بتفضل زي ما كانت
    'top', (select coalesce(jsonb_agg(jsonb_build_object(
          'grade', t.grade, 'rank', t.rn, 'name', t.name, 'phone', t.phone, 'score', t.score, 'at', t.achieved_at)
          order by t.rn), '[]')
      from (
        select w.grade, st.name, st.phone, w.score, w.achieved_at,
               row_number() over (order by w.score desc, w.achieved_at) rn
        from weekly_best w join students st on st.id = w.student_id
        where w.week_start = wk and w.grade = p_grade
          and (st.grade = w.grade or wk < hg_week_start(now()))
      ) t where t.rn <= 3),
    -- إحصائيات الأسبوع من الإجابات (السؤال اللي اتعرض ومتجاوبش مش محسوب، ولا الأسئلة التجريبية القديمة)
    'summary', (select jsonb_build_object(
          'students', count(distinct r.student_id),
          'rounds', count(distinct r.id) filter (where r.finished_at is not null),
          'answered', count(a.idx) filter (where a.ok is not null),
          'correct', count(a.idx) filter (where a.ok))
      from rounds r left join answers a on a.round_id = r.id and a.question_id ~ '^[uc][0-9]+-l[0-9]+-'
      where r.grade = p_grade and hg_week_start(r.started_at) = wk),
    -- لكل درس (u1-l1 في تانية، c1-l1 في تالتة): عدد الإجابات والصح
    'lessons', (select coalesce(jsonb_agg(jsonb_build_object('lesson', l, 'answered', n, 'correct', c) order by l), '[]')
      from (
        select substring(a.question_id from '^([uc][0-9]+-l[0-9]+)-') l, count(*) n, count(*) filter (where a.ok) c
        from answers a join rounds r on r.id = a.round_id
        where r.grade = p_grade and hg_week_start(r.started_at) = wk and a.ok is not null
        group by 1 having substring(a.question_id from '^([uc][0-9]+-l[0-9]+)-') is not null
      ) x),
    -- أكتر 10 أسئلة اتغلط فيها (اتجاوبت 5 مرات على الأقل)، ومعاها أكتر إجابة غلط اتختارت
    'hard', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', h.id, 'text', q.text, 'choices', to_jsonb(q.choices), 'correct', q.correct,
          'answered', h.n, 'wrong', h.w, 'top_wrong', tw.chosen, 'top_wrong_n', coalesce(tw.k, 0))
          order by h.w::numeric / h.n desc, h.n desc), '[]')
      from (
        select a.question_id id, count(*) n, count(*) filter (where not a.ok) w
        from answers a join rounds r on r.id = a.round_id join questions aq on aq.id = a.question_id and aq.active
        where r.grade = p_grade and hg_week_start(r.started_at) = wk and a.ok is not null
        group by a.question_id
        having count(*) >= 5 and count(*) filter (where not a.ok) > 0
        order by count(*) filter (where not a.ok)::numeric / count(*) desc, count(*) desc
        limit 10
      ) h
      join questions q on q.id = h.id
      left join lateral (
        select a.chosen, count(*) k
        from answers a join rounds r on r.id = a.round_id
        where a.question_id = h.id and r.grade = p_grade and hg_week_start(r.started_at) = wk and a.ok = false and a.chosen is not null
        group by a.chosen order by count(*) desc, a.chosen limit 1
      ) tw on true),
    -- الأعطال الفنية اللي اتسجلت في الأسبوع (من غير أي بيانات عن الطالب)، الأكتر تكرارًا الأول
    'errors', (select coalesce(jsonb_agg(jsonb_build_object(
          'msg', e.msg, 'place', e.place, 'n', e.n, 'last', e.last,
          -- أحدث نسخة من اللعبة ظهر فيها العطل (من كل الأسابيع): اللوحة بتعرف منها اتحل ولا لسه
          'ver', (select max(c.ver collate "C") from client_errors c where c.msg = e.msg),
          'android', e.android, 'ios', e.ios, 'pc', e.n - e.android - e.ios)
          order by e.n desc, e.last desc), '[]')
      from (
        select msg, max(place) place, count(*) n, max(at) last,
               count(*) filter (where ua ~ 'Android') android,
               count(*) filter (where ua ~ 'iPhone|iPad|iPod') ios
        from client_errors where hg_week_start(at) = wk
        group by msg order by count(*) desc, max(at) desc limit 30
      ) e)
  );
end $$;

-- زرار «صحّح السنة»: بينقل الطالب لسنته الصح. نقاطه وجولاته القديمة بتفضل محفوظة في سنتها.
create or replace function hg_teacher_set_grade(p_password text, p_phone text, p_grade text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform hg_teacher_check(p_password);
  if p_grade is null or p_grade not in ('bac2', 'sec3') then raise exception 'bad_grade'; end if;
  update students set grade = p_grade, grade_set = true where phone = p_phone;
  if not found then raise exception 'no_student'; end if;
end $$;

-- كلمة سر لوحة المستر: بتتعمل من SQL Editor بس (مش متاحة للموبايل):
--   select hg_admin_set_teacher_password('كلمة السر');
create or replace function hg_admin_set_teacher_password(p_password text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if char_length(p_password) < 6 then raise exception 'password_too_short'; end if;
  insert into app_config (key, value) values ('teacher_password', crypt(p_password, gen_salt('bf')))
    on conflict (key) do update set value = excluded.value;
  return 'ok';
end $$;

-- ---------- الصلاحيات ----------
-- الموبايل مالوش أي وصول للجداول؛ الدوال اللي تحت بس
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  hg_login(text),
  hg_register(text, text, text, text),
  hg_set_grade(uuid, text),
  hg_set_icon(uuid, text),
  hg_me(uuid),
  hg_start_round(uuid, text),
  hg_show(uuid, uuid, int),
  hg_answer(uuid, uuid, int, int),
  hg_finish(uuid, uuid, boolean, int),
  hg_shop_buy(uuid, text),
  hg_shop_equip(uuid, text, text),
  hg_log_error(text, text, text, text),
  hg_board(uuid),
  hg_teacher_report(text, date, text),
  hg_teacher_set_grade(text, text, text)
to anon;
