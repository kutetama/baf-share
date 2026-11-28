-- 바프공유 MVP 2차 슬라이스: 탐색 · 응원 · 조회 · 신고 · 파트너(문의·초대코드) · 운영
--
-- 원칙 (1차와 같음)
-- * 클라이언트 권한은 최소로. 상태를 바꾸는 일은 대부분 security definer RPC 가 검증한 뒤 한다.
-- * 응원·조회 숫자는 화보 주인에게만 보인다 (FR-16). 테이블 자체는 클라이언트가 못 읽는다.
-- * 운영자 = profiles.role = 'admin'. 운영자도 비공개 화보는 못 본다. 심사 대기·공개 중·신고된 화보만 본다.
-- * 파일럿은 가입이 닫혀 있어 독자는 대부분 익명이다. 응원·조회는 브라우저 쿠키의 익명 키로 구분한다.
--   (쿠키를 지우면 다시 누를 수 있다. 시도 횟수 제한은 출시 전 과제)

-- ---------------------------------------------------------------------------
-- 운영 가이드라인 체크리스트 (요구사항 5장). 앱(src/lib/guidelines.ts)과 같은 키.
-- ---------------------------------------------------------------------------
create or replace function public.guideline_keys() returns text[]
language sql immutable as $$
  select array['exposure', 'pose', 'extreme_diet', 'comparison', 'ai', 'pledge'];
$$;

-- ---------------------------------------------------------------------------
-- 파트너 계정 (파트너 ↔ 사용자)
-- ---------------------------------------------------------------------------
create table public.partner_members (
  partner_id uuid not null references public.partners (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (partner_id, user_id)
);
create index partner_members_user_idx on public.partner_members (user_id);

create or replace function public.is_partner_member(p_partner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partner_members where partner_id = p_partner and user_id = auth.uid());
$$;

-- 파트너 화면을 볼 수 있는가 (소속 파트너 또는 운영자)
create or replace function public.can_manage_partner(p_partner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or public.is_partner_member(p_partner);
$$;

-- ---------------------------------------------------------------------------
-- 화보: 에디터 픽
-- ---------------------------------------------------------------------------
alter table public.pictorials add column editor_pick boolean not null default false;
alter table public.pictorials add column picked_at timestamptz;
create index pictorials_explore_idx on public.pictorials (approved_at desc)
  where visibility = 'public' and review = 'approved' and not hidden;

-- ---------------------------------------------------------------------------
-- 응원 (FR-14) · 조회 (FR-16)
-- ---------------------------------------------------------------------------
-- voter: 로그인 사용자는 'u:<uid>', 익명은 'a:<쿠키 uuid>'
create table public.cheers (
  pictorial_id uuid not null references public.pictorials (id) on delete cascade,
  kind text not null check (kind in ('steady', 'inspired', 'support')),
  voter text not null check (voter ~ '^[ua]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  created_at timestamptz not null default now(),
  primary key (pictorial_id, kind, voter)
);

-- 같은 사람이 같은 날 여러 번 열어도 한 번으로 센다 (한국 시간 기준 하루)
create table public.pictorial_views (
  pictorial_id uuid not null references public.pictorials (id) on delete cascade,
  viewer text not null check (viewer ~ '^[ua]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  day date not null default ((now() at time zone 'Asia/Seoul')::date),
  source text not null check (source in ('public', 'link')),
  created_at timestamptz not null default now(),
  primary key (pictorial_id, viewer, day)
);
create index pictorial_views_source_idx on public.pictorial_views (source, pictorial_id);

-- ---------------------------------------------------------------------------
-- 리드 · 신고: 1차에서 만든 테이블에 칸 추가
-- ---------------------------------------------------------------------------
-- 화보가 지워져도 '화보에서 온 문의'였다는 사실은 남긴다 (전환율 계산)
alter table public.leads add column source text not null default 'partner_page'
  check (source in ('pictorial', 'partner_page'));
-- 동의한 문장 그대로 보관 (NFR-06 항목별 동의 기록)
alter table public.leads add column consent_text text not null default '';
create index leads_partner_idx on public.leads (partner_id, created_at desc);

alter table public.reports add column detail text not null default '' check (char_length(detail) <= 500);
-- 신고 시점의 화보 내용 사본. 화보가 지워지거나 바뀌어도 남는다.
alter table public.reports add column evidence jsonb not null default '{}'::jsonb;
-- evidence 버킷에 복사한 축소본 경로들 (서버가 신고 직후 채운다)
alter table public.reports add column evidence_paths text[] not null default '{}';
alter table public.reports add column resolution_note text not null default '' check (char_length(resolution_note) <= 500);
create index reports_open_idx on public.reports (created_at desc) where status = 'open';
create index reports_pictorial_idx on public.reports (pictorial_id);

-- ---------------------------------------------------------------------------
-- 운영자가 볼 수 있는 화보: 공개 범위가 '공개'(심사 대기·공개 중 포함)이거나 신고된 적이 있는 것.
-- 비공개·링크 공유 화보는 운영자도 못 본다.
-- ---------------------------------------------------------------------------
create or replace function public.admin_can_view(p_pictorial uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() and (
    exists (select 1 from public.pictorials where id = p_pictorial and visibility = 'public')
    or exists (select 1 from public.reports where pictorial_id = p_pictorial)
  );
$$;

drop policy pictorials_select on public.pictorials;
create policy pictorials_select on public.pictorials for select to anon, authenticated
  using (
    owner_id = (select auth.uid())
    or (visibility = 'public' and review = 'approved' and not hidden)
    or public.admin_can_view(id)
  );

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to anon, authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or exists (
      select 1 from public.pictorials p
      where p.owner_id = profiles.id and p.visibility = 'public' and p.review = 'approved' and not p.hidden
    )
  );

-- Storage: 운영자는 볼 수 있는 화보의 축소본·썸네일을 서명할 수 있다 (원본은 아님)
create or replace function public.photo_object_admin_viewable(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
begin
  if not public.is_admin() then
    return false;
  end if;
  if array_length(parts, 1) <> 4 or parts[4] not in ('display.jpg', 'thumb.jpg')
     or parts[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (select 1 from public.pictorials p where p.id = parts[2]::uuid and p.owner_id::text = parts[1])
     and public.admin_can_view(parts[2]::uuid);
end $$;

drop policy photos_select on storage.objects;
create policy photos_select on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'photos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text
         or public.photo_object_is_public(name)
         or public.photo_object_admin_viewable(name))
  );
-- 영구 삭제한 화보의 파일은 서버가 admin_resolve_report 결과 경로로 지운다 (service role).
-- 운영자 계정에 남의 폴더 삭제 권한을 주지 않는다.

-- 신고 증거 버킷: 운영자만 읽는다. 쓰기는 서버(service role)만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 31457280, array['image/jpeg'])
on conflict (id) do update set public = false;
create policy evidence_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and public.is_admin());

-- ---------------------------------------------------------------------------
-- 권한 · RLS
-- ---------------------------------------------------------------------------
revoke all on public.partner_members, public.cheers, public.pictorial_views from anon, authenticated;
alter table public.partner_members enable row level security;
alter table public.cheers enable row level security;
alter table public.pictorial_views enable row level security;

-- 파트너 소속: 본인 것과 운영자
grant select on public.partner_members to authenticated;
create policy partner_members_select on public.partner_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

-- 리드: 그 파트너 소속과 운영자만 읽는다. 쓰기는 submit_lead / mark_leads_read 로만.
grant select on public.leads to authenticated;
create policy leads_select on public.leads for select to authenticated
  using (public.can_manage_partner(partner_id));

-- 초대코드: 그 파트너 소속과 운영자만 읽는다 (누가 썼는지는 안 보임). 발급은 issue_invite_code 로만.
grant select (code, partner_id, created_at, used_at) on public.invite_codes to authenticated;
create policy invite_codes_select on public.invite_codes for select to authenticated
  using (public.can_manage_partner(partner_id));

-- 신고 · 감사 로그: 운영자만 읽는다
grant select on public.reports to authenticated;
create policy reports_select on public.reports for select to authenticated using (public.is_admin());
grant select on public.audit_log to authenticated;
create policy audit_log_select on public.audit_log for select to authenticated using (public.is_admin());

-- cheers, pictorial_views: 클라이언트 권한 없음 (RPC 로만)

-- ---------------------------------------------------------------------------
-- 감사 로그: 에디터 픽도 남긴다 (나머지는 1차 트리거가 이미 남김)
-- ---------------------------------------------------------------------------
create or replace function public.pictorials_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit('pictorial.create', new.id, jsonb_build_object('title', new.title, 'visibility', new.visibility));
  elsif tg_op = 'DELETE' then
    perform public.audit('pictorial.delete', old.id, jsonb_build_object('title', old.title));
  else
    if new.visibility is distinct from old.visibility then
      perform public.audit('pictorial.visibility', new.id,
        jsonb_build_object('from', old.visibility, 'to', new.visibility, 'review', new.review, 'title', new.title));
    end if;
    if new.review is distinct from old.review then
      perform public.audit('pictorial.review', new.id,
        jsonb_build_object('from', old.review, 'to', new.review, 'title', new.title, 'reason', new.reject_reason));
    end if;
    if new.partner_consent is distinct from old.partner_consent then
      perform public.audit('pictorial.partner_consent', new.id, jsonb_build_object('consent', new.partner_consent, 'title', new.title));
    end if;
    if new.hidden is distinct from old.hidden then
      perform public.audit('pictorial.hidden', new.id, jsonb_build_object('hidden', new.hidden, 'title', new.title));
    end if;
    if new.editor_pick is distinct from old.editor_pick then
      perform public.audit('pictorial.editor_pick', new.id, jsonb_build_object('pick', new.editor_pick, 'title', new.title));
    end if;
  end if;
  return null;
end $$;

-- 공개에서 내려가거나 승인이 풀리면 에디터 픽도 내린다 (다시 공개돼도 운영자가 다시 고른다)
create or replace function public.pictorials_unpick() returns trigger
language plpgsql as $$
begin
  if new.editor_pick and not (new.visibility = 'public' and new.review = 'approved' and not new.hidden) then
    new.editor_pick := false;
    new.picked_at := null;
  end if;
  return new;
end $$;
-- 이름순으로 pictorials_before_write 다음에 돈다 (review 가 먼저 정해진 뒤)
create trigger pictorials_unpick before update on public.pictorials
  for each row execute function public.pictorials_unpick();

-- ---------------------------------------------------------------------------
-- 읽을 수 있는 화보인지: 공개(+승인+비노출 아님) 이거나 유효한 공유 링크(+비밀번호)
-- ---------------------------------------------------------------------------
create or replace function public._reader_access(p_pictorial uuid, p_token text, p_password text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  l record;
begin
  if public.pictorial_is_public(p_pictorial) then
    return 'public';
  end if;
  if p_token is null then
    return null;
  end if;
  select sl.password_hash into l from public.share_links sl join public.pictorials p on p.id = sl.pictorial_id
   where sl.token = p_token and sl.pictorial_id = p_pictorial and sl.revoked_at is null
     and (sl.expires_at is null or sl.expires_at > now())
     and p.visibility = 'link' and not p.hidden;
  if not found then
    return null;
  end if;
  if l.password_hash is not null
     and (p_password is null or extensions.crypt(p_password, l.password_hash) <> l.password_hash) then
    return null;
  end if;
  return 'link';
end $$;
revoke all on function public._reader_access(uuid, text, text) from public, anon, authenticated;

-- 로그인 사용자면 'u:<uid>', 아니면 익명 키
create or replace function public._voter(p_anon uuid) returns text
language sql stable set search_path = '' as $$
  select case when auth.uid() is not null then 'u:' || auth.uid()::text
              when p_anon is not null then 'a:' || p_anon::text end;
$$;
revoke all on function public._voter(uuid) from public, anon, authenticated;

-- 응원 켜기/끄기. 돌려주는 값: 지금 켜져 있는지. 주인은 자기 화보에 못 누른다.
create or replace function public.toggle_cheer(
  p_pictorial uuid, p_kind text, p_voter uuid, p_token text default null, p_password text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v text := public._voter(p_voter);
begin
  if v is null or public._reader_access(p_pictorial, p_token, p_password) is null then
    raise exception 'not_readable' using errcode = '42501';
  end if;
  if p_kind not in ('steady', 'inspired', 'support') then
    raise exception 'kind_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from public.pictorials where id = p_pictorial and owner_id = auth.uid()) then
    raise exception 'own_pictorial' using errcode = '42501';
  end if;
  delete from public.cheers where pictorial_id = p_pictorial and kind = p_kind and voter = v;
  if found then
    return false;
  end if;
  insert into public.cheers (pictorial_id, kind, voter) values (p_pictorial, p_kind, v);
  return true;
end $$;

-- 내가(이 브라우저가) 누른 응원 종류. 숫자는 주지 않는다.
create or replace function public.my_cheers(
  p_pictorial uuid, p_voter uuid, p_token text default null, p_password text default null
) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v text := public._voter(p_voter);
begin
  if v is null or public._reader_access(p_pictorial, p_token, p_password) is null then
    return '{}';
  end if;
  return coalesce((select array_agg(kind order by kind) from public.cheers where pictorial_id = p_pictorial and voter = v), '{}');
end $$;

-- 조회 기록. 주인 본인의 열람은 세지 않는다.
create or replace function public.record_view(
  p_pictorial uuid, p_voter uuid, p_token text default null, p_password text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v text := public._voter(p_voter);
  a text := public._reader_access(p_pictorial, p_token, p_password);
begin
  if v is null or a is null then
    return;
  end if;
  if exists (select 1 from public.pictorials where id = p_pictorial and owner_id = auth.uid()) then
    return;
  end if;
  insert into public.pictorial_views (pictorial_id, viewer, source) values (p_pictorial, v, a)
  on conflict do nothing;
end $$;

-- 주인 통계 (FR-16): 내 화보별 조회 수와 응원 수. 다른 사람에게는 어떤 숫자도 주지 않는다.
create or replace function public.my_pictorial_stats() returns table (
  pictorial_id uuid, views bigint, steady bigint, inspired bigint, support bigint
)
language sql stable security definer set search_path = '' as $$
  select p.id,
         (select count(*) from public.pictorial_views v where v.pictorial_id = p.id),
         (select count(*) from public.cheers c where c.pictorial_id = p.id and c.kind = 'steady'),
         (select count(*) from public.cheers c where c.pictorial_id = p.id and c.kind = 'inspired'),
         (select count(*) from public.cheers c where c.pictorial_id = p.id and c.kind = 'support')
    from public.pictorials p
   where p.owner_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- 신고 (FR-08): 접수하면 즉시 비노출, 그 시점 내용을 증거로 남긴다
-- ---------------------------------------------------------------------------
create or replace function public.submit_report(p_pictorial uuid, p_reason text, p_detail text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p record;
  v_id uuid;
begin
  if p_reason not in ('unauthorized', 'minor', 'guideline') then
    raise exception 'reason_invalid' using errcode = '22023';
  end if;
  if char_length(coalesce(p_detail, '')) > 500 then
    raise exception 'detail_too_long' using errcode = '22023';
  end if;
  -- 공개 중인 화보만 신고할 수 있다 (이미 비노출이면 운영자가 보고 있음)
  select * into p from public.pictorials
   where id = p_pictorial and visibility = 'public' and review = 'approved' and not hidden
   for update;
  if not found then
    raise exception 'not_reportable' using errcode = 'P0001';
  end if;
  update public.pictorials set hidden = true where id = p.id;
  insert into public.reports (pictorial_id, reporter_id, reason, detail, evidence)
  values (
    p.id, auth.uid(), p_reason, btrim(coalesce(p_detail, '')),
    jsonb_build_object(
      'title', p.title, 'subtitle', p.subtitle, 'theme', p.theme, 'period', p.period,
      'template', p.template, 'blocks', p.blocks, 'owner_id', p.owner_id, 'verified', p.verified,
      'partner_id', p.partner_id, 'content_hash', p.content_hash, 'created_at', p.created_at,
      'photos', coalesce((
        select jsonb_agg(ph.storage_path order by ph.position)
          from public.pictorial_photos ph where ph.pictorial_id = p.id
      ), '[]'::jsonb)
    )
  )
  returning id into v_id;
  perform public.audit('report.create', p.id, jsonb_build_object('report_id', v_id, 'reason', p_reason, 'title', p.title));
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 문의 (FR-11)
-- ---------------------------------------------------------------------------
create or replace function public.submit_lead(
  p_partner uuid, p_pictorial uuid, p_name text, p_contact text, p_message text, p_consent boolean, p_consent_text text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not coalesce(p_consent, false) then
    raise exception 'consent_required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.partners where id = p_partner) then
    raise exception 'partner_not_found' using errcode = 'P0001';
  end if;
  -- 화보에서 온 문의는 그 화보가 공개 중이고 이 파트너가 촬영한 화보여야 한다
  if p_pictorial is not null and not exists (
    select 1 from public.pictorials
     where id = p_pictorial and partner_id = p_partner
       and visibility = 'public' and review = 'approved' and not hidden
  ) then
    raise exception 'pictorial_invalid' using errcode = 'P0001';
  end if;
  insert into public.leads (partner_id, pictorial_id, source, name, contact, message, consent_third_party, consent_text)
  values (
    p_partner, p_pictorial, case when p_pictorial is null then 'partner_page' else 'pictorial' end,
    btrim(p_name), btrim(p_contact), btrim(coalesce(p_message, '')), true, left(coalesce(p_consent_text, ''), 300)
  )
  returning id into v_id;
  -- TODO(출시 전): 파트너 알림(이메일·알림톡), 같은 연락처 반복 접수 제한
  return v_id;
end $$;

create or replace function public.mark_leads_read(p_partner uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_partner(p_partner) then
    raise exception 'not_partner' using errcode = '42501';
  end if;
  -- 운영자가 대신 열어 본 것은 '읽음'으로 바꾸지 않는다 (파트너 본인이 아직 못 봤으므로)
  if public.is_partner_member(p_partner) then
    update public.leads set read_at = now() where partner_id = p_partner and read_at is null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 초대코드 발급 (FR-07). 파트너 소속 또는 운영자.
-- ---------------------------------------------------------------------------
create or replace function public.issue_invite_code(p_partner uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text;
  v_code text;
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- 헷갈리는 0/O, 1/I/L 제외
  b bytea;
  i int;
begin
  if not public.can_manage_partner(p_partner) then
    raise exception 'not_partner' using errcode = '42501';
  end if;
  select left(regexp_replace(upper(slug), '[^A-Z0-9]', '', 'g'), 10) into v_prefix from public.partners where id = p_partner;
  if coalesce(v_prefix, '') = '' then
    v_prefix := 'BAF';
  end if;
  loop
    b := extensions.gen_random_bytes(6);
    v_code := v_prefix || '-';
    for i in 0..5 loop
      v_code := v_code || substr(alphabet, (get_byte(b, i) % length(alphabet)) + 1, 1);
    end loop;
    begin
      insert into public.invite_codes (code, partner_id) values (v_code, p_partner);
      exit;
    exception when unique_violation then
      -- 드물게 겹치면 다시 뽑는다
    end;
  end loop;
  perform public.audit('invite_code.issue', null, jsonb_build_object('partner_id', p_partner, 'code', v_code));
  return v_code;
end $$;

-- ---------------------------------------------------------------------------
-- 운영 (FR-05 · FR-08 · FR-12)
-- ---------------------------------------------------------------------------
create or replace function public._assert_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
end $$;
revoke all on function public._assert_admin() from public, anon, authenticated;

-- 심사. 승인은 체크리스트를 모두 확인했고, 운영자가 본 내용(지문)이 지금과 같을 때만.
create or replace function public.admin_review(
  p_pictorial uuid, p_approve boolean, p_checklist text[], p_reason text, p_content_hash text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  perform public._assert_admin();
  select * into p from public.pictorials where id = p_pictorial for update;
  if not found or p.visibility <> 'public' or p.review <> 'pending' or p.hidden then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  if p.content_hash is distinct from p_content_hash then
    raise exception 'content_changed' using errcode = 'P0001';
  end if;
  if p_approve then
    if not (public.guideline_keys() <@ coalesce(p_checklist, '{}') and coalesce(p_checklist, '{}') <@ public.guideline_keys()) then
      raise exception 'checklist_incomplete' using errcode = '22023';
    end if;
    update public.pictorials set review = 'approved' where id = p.id;
  else
    if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    update public.pictorials set review = 'rejected', reject_reason = btrim(p_reason) where id = p.id;
  end if;
  perform public.audit('admin.review', p.id, jsonb_build_object(
    'decision', case when p_approve then 'approved' else 'rejected' end,
    'checklist', to_jsonb(coalesce(p_checklist, '{}')), 'reason', p_reason, 'title', p.title));
end $$;

-- 신고 처리. restore = 문제없음, 다시 노출. purge = 화보 영구 삭제 (증거 사본은 남음).
-- 같은 화보의 열린 신고는 한꺼번에 처리한다. purge 는 지워야 할 Storage 경로를 돌려준다.
create or replace function public.admin_resolve_report(p_report uuid, p_action text, p_note text default '')
returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_paths text[] := '{}';
  v_title text;
begin
  perform public._assert_admin();
  if p_action not in ('restore', 'purge') then
    raise exception 'action_invalid' using errcode = '22023';
  end if;
  select * into r from public.reports where id = p_report and status = 'open' for update;
  if not found then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  select title into v_title from public.pictorials where id = r.pictorial_id;
  -- 신고 행을 먼저 닫는다 (화보를 지우면 pictorial_id 가 null 이 되므로)
  update public.reports
     set status = case when p_action = 'restore' then 'restored' else 'purged' end,
         handled_by = auth.uid(), handled_at = now(), resolution_note = left(btrim(coalesce(p_note, '')), 500)
   where status = 'open' and (id = r.id or (r.pictorial_id is not null and pictorial_id = r.pictorial_id));
  if p_action = 'restore' then
    update public.pictorials set hidden = false where id = r.pictorial_id;
  elsif r.pictorial_id is not null then
    select coalesce(array_agg(storage_path), '{}') into v_paths from public.pictorial_photos where pictorial_id = r.pictorial_id;
    delete from public.pictorials where id = r.pictorial_id;
  end if;
  perform public.audit('admin.report_' || p_action, r.pictorial_id,
    jsonb_build_object('report_id', r.id, 'title', coalesce(v_title, r.evidence ->> 'title'), 'note', p_note));
  return v_paths;
end $$;

create or replace function public.admin_set_pick(p_pictorial uuid, p_pick boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._assert_admin();
  if p_pick and not public.pictorial_is_public(p_pictorial) then
    raise exception 'not_public' using errcode = 'P0001';
  end if;
  update public.pictorials
     set editor_pick = p_pick, picked_at = case when p_pick then now() end
   where id = p_pictorial;
end $$;

-- 관리자 열람 기록 (NFR-07)
create or replace function public.admin_log_view(p_pictorial uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._assert_admin();
  if not public.admin_can_view(p_pictorial) then
    raise exception 'not_viewable' using errcode = '42501';
  end if;
  perform public.audit('admin.view', p_pictorial, jsonb_build_object(
    'title', (select title from public.pictorials where id = p_pictorial)));
end $$;

-- 리드 통계: 전체 문의, 화보에서 온 문의, 공개 화보 조회, 파트너별 문의 수
-- 조회 대비 전환 = 화보에서 온 문의 / 공개 화보 조회 (요구사항 7장 지표)
create or replace function public.admin_lead_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._assert_admin();
  return jsonb_build_object(
    'total', (select count(*) from public.leads),
    'from_pictorial', (select count(*) from public.leads where source = 'pictorial'),
    'public_views', (select count(*) from public.pictorial_views where source = 'public'),
    'link_views', (select count(*) from public.pictorial_views where source = 'link'),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pt.id, 'name', pt.name,
        'leads', (select count(*) from public.leads l where l.partner_id = pt.id),
        'from_pictorial', (select count(*) from public.leads l where l.partner_id = pt.id and l.source = 'pictorial'),
        'gallery_views', (select count(*) from public.pictorial_views v join public.pictorials p on p.id = v.pictorial_id
                           where p.partner_id = pt.id and v.source = 'public')
      ) order by pt.name)
      from public.partners pt
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------------
-- 링크 공유본: 끝 페이지의 '스튜디오 보기' 링크를 위해 파트너 slug 도 돌려준다 (나머지는 1차와 같음)
-- ---------------------------------------------------------------------------
create or replace function public.resolve_share_link(p_token text, p_password text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  l record;
  p record;
begin
  select * into l from public.share_links
   where token = p_token and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into p from public.pictorials where id = l.pictorial_id and visibility = 'link' and not hidden;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  if l.password_hash is not null then
    if p_password is null or p_password = '' then
      return jsonb_build_object('status', 'password_required');
    end if;
    if extensions.crypt(p_password, l.password_hash) <> l.password_hash then
      return jsonb_build_object('status', 'wrong_password');
    end if;
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'pictorial', jsonb_build_object(
      'id', p.id, 'title', p.title, 'subtitle', p.subtitle, 'theme', p.theme, 'period', p.period,
      'template', p.template, 'verified', p.verified, 'blocks', p.blocks, 'partner_id', p.partner_id
    ),
    'author', (select display_name from public.profiles where id = p.owner_id),
    'partner', (select jsonb_build_object('slug', slug, 'name', name, 'area', area, 'price_range', price_range, 'kind', kind)
                  from public.partners where id = p.partner_id),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'width', ph.width, 'height', ph.height)
                       order by ph.position)
        from public.pictorial_photos ph where ph.pictorial_id = p.id
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------------
-- 실행 권한
-- ---------------------------------------------------------------------------
revoke all on function
  public.toggle_cheer(uuid, text, uuid, text, text), public.my_cheers(uuid, uuid, text, text),
  public.record_view(uuid, uuid, text, text), public.submit_report(uuid, text, text),
  public.submit_lead(uuid, uuid, text, text, text, boolean, text),
  public.my_pictorial_stats(), public.mark_leads_read(uuid), public.issue_invite_code(uuid),
  public.admin_review(uuid, boolean, text[], text, text), public.admin_resolve_report(uuid, text, text),
  public.admin_set_pick(uuid, boolean), public.admin_log_view(uuid), public.admin_lead_stats()
  from public, anon;
-- 익명 독자도 부르는 것
grant execute on function
  public.toggle_cheer(uuid, text, uuid, text, text), public.my_cheers(uuid, uuid, text, text),
  public.record_view(uuid, uuid, text, text), public.submit_report(uuid, text, text),
  public.submit_lead(uuid, uuid, text, text, text, boolean, text)
  to anon, authenticated;
-- 로그인 사용자만 (안에서 주인·파트너·운영자 여부를 다시 확인)
grant execute on function
  public.my_pictorial_stats(), public.mark_leads_read(uuid), public.issue_invite_code(uuid),
  public.admin_review(uuid, boolean, text[], text, text), public.admin_resolve_report(uuid, text, text),
  public.admin_set_pick(uuid, boolean), public.admin_log_view(uuid), public.admin_lead_stats()
  to authenticated;
