-- 바프공유 MVP 1차 뼈대 스키마
--
-- 원칙
-- * 모든 테이블 RLS 켬. anon/authenticated 의 기본 ALL 권한은 회수하고 필요한 컬럼만 다시 준다.
--   (RLS 는 행만 거른다. verified·partner_id·review·hidden 같은 칸은 컬럼 권한으로 막는다.)
-- * 화보는 주인만 읽고 쓴다. 남이 읽는 길은 두 개뿐이다.
--     1) 공개 + 승인 + 비노출 아님  → RLS select 정책
--     2) 유효한 공유 링크 토큰     → resolve_share_link() (security definer)
-- * 사진은 비공개 버킷 photos 에만 둔다. 서명 URL 로만 내보내고, 원본(original)은 누구에게도 서명하지 않는다.
-- * 나중 슬라이스(탐색·응원·파트너·리드·운영)가 붙을 자리는 TODO 로 표시한다.

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 30),
  role text not null default 'user' check (role in ('user', 'admin')),
  -- TODO(출시 전): 성인인증 결과. 예) adult_verified_at timestamptz
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1), ''), 30)
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------------------
-- partners / invite codes
-- ---------------------------------------------------------------------------

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  kind text not null check (kind in ('studio', 'gym')),
  area text not null default '',
  price_range text not null default '',
  intro text not null default '',
  created_at timestamptz not null default now()
  -- TODO(파트너 슬라이스): partner_members (파트너 계정 ↔ 사용자), 문의 알림 설정
);

-- 초대코드는 1회용. 고객 한 명이 화보 하나에 쓴다.
create table public.invite_codes (
  code text primary key check (code = upper(code) and code ~ '^[A-Z0-9-]{4,32}$'),
  partner_id uuid not null references public.partners (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null,
  pictorial_id uuid -- FK 는 pictorials 생성 뒤에 건다
);

-- ---------------------------------------------------------------------------
-- pictorials
-- ---------------------------------------------------------------------------

-- 이야기 블록: 순서 있는 배열. 각 원소는 type 이 있는 객체.
-- 세부 모양은 앱(src/lib/blocks.ts)에서 정리·검증하고, DB 는 바깥 틀과 크기만 지킨다.
create or replace function public.blocks_valid(b jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(b) = 'array'
     and jsonb_array_length(b) <= 30
     and octet_length(b::text) <= 200000 -- 앱 한도(LIMITS.storyChars) 보다 넉넉하게
     and not exists (
       select 1 from jsonb_array_elements(b) e
       where jsonb_typeof(e) <> 'object'
          or coalesce(e ->> 'type', '') not in ('metrics', 'log', 'qa', 'text', 'quote')
     );
$$;

create table public.pictorials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 30),
  subtitle text not null default '' check (char_length(subtitle) <= 40),
  theme text not null default '' check (char_length(theme) <= 30),
  period text not null default '' check (char_length(period) <= 20),
  template text not null default 'cover' check (template in ('cover', 'gallery', 'docu')),
  visibility text not null default 'private' check (visibility in ('private', 'link', 'public')),
  review text not null default 'none' check (review in ('none', 'pending', 'approved', 'rejected')),
  reject_reason text,
  hidden boolean not null default false,          -- 신고로 즉시 비노출 (FR-08)
  partner_id uuid references public.partners (id) on delete set null,
  verified boolean not null default false,        -- 초대코드로 만든 화보 = 실제 촬영 인증 (FR-07)
  partner_consent boolean not null default false, -- 파트너 페이지 노출 동의 (FR-10)
  series_prev_id uuid references public.pictorials (id) on delete set null, -- 후속 화보 (FR-15)
  blocks jsonb not null default '[]'::jsonb check (public.blocks_valid(blocks)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pictorials_owner_idx on public.pictorials (owner_id, created_at desc);
create index pictorials_public_idx on public.pictorials (created_at desc)
  where visibility = 'public' and review = 'approved' and not hidden;

alter table public.invite_codes
  add constraint invite_codes_pictorial_fk foreign key (pictorial_id)
  references public.pictorials (id) on delete set null;

-- 공개 범위가 바뀔 때 심사 상태를 맞춘다. (프로토타입 동작과 같음)
--   * 공개로 바꾸면: 승인된 적 없거나 반려됐으면 심사 대기
--   * 공개에서 내리면: 심사 대기였으면 취소
--   * 승인된 화보의 글·템플릿이 바뀌면 승인을 풀고 다시 심사 (공개 중이면 pending, 아니면 none)
--     사진이 바뀌는 경우는 pictorial_photos 트리거가 같은 일을 한다.
-- 1차 뼈대에는 편집 화면이 없고 사용자 컬럼 권한도 visibility·partner_consent 뿐이지만, 다음 슬라이스용 안전장치로 둔다.
create or replace function public.pictorials_before_write() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.review := case when new.visibility = 'public' then 'pending' else 'none' end;
  elsif new.visibility is distinct from old.visibility then
    if new.visibility = 'public' and old.review in ('none', 'rejected') then
      new.review := 'pending';
      new.reject_reason := null;
    elsif new.visibility <> 'public' and old.review = 'pending' then
      new.review := 'none';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.review = 'approved' and new.review = 'approved'
     and (new.title, new.subtitle, new.theme, new.period, new.template, new.blocks)
         is distinct from (old.title, old.subtitle, old.theme, old.period, old.template, old.blocks) then
    new.review := case when new.visibility = 'public' then 'pending' else 'none' end;
  end if;
  -- 파트너가 없으면 노출 동의는 의미가 없다
  if new.partner_id is null then
    new.partner_consent := false;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger pictorials_before_write
  before insert or update on public.pictorials
  for each row execute function public.pictorials_before_write();

create or replace function public.pictorial_is_public(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pictorials
    where id = pid and visibility = 'public' and review = 'approved' and not hidden
  );
$$;

-- ---------------------------------------------------------------------------
-- photos
-- ---------------------------------------------------------------------------

-- storage_path = '{owner_id}/{pictorial_id}/{photo_id}' (버킷 photos 안의 폴더)
--   {storage_path}/original     원본. 서명하지 않는다 (NFR-01).
--   {storage_path}/display.jpg  뷰어용 축소본 (긴 변 1440px, EXIF 제거)
--   {storage_path}/thumb.jpg    목록용 썸네일 (긴 변 480px)
create table public.pictorial_photos (
  id uuid primary key default gen_random_uuid(),
  pictorial_id uuid not null references public.pictorials (id) on delete cascade,
  position smallint not null check (position between 0 and 19),
  storage_path text not null unique,
  width integer,
  height integer,
  created_at timestamptz not null default now(),
  unique (pictorial_id, position) deferrable initially deferred
);

-- 승인된 화보의 사진이 바뀌면(추가·순서·삭제) 승인을 푼다
create or replace function public.photos_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_pid uuid;
begin
  if tg_op = 'DELETE' then
    v_pid := old.pictorial_id;
  else
    v_pid := new.pictorial_id;
  end if;
  update public.pictorials
     set review = case when visibility = 'public' then 'pending' else 'none' end
   where id = v_pid and review = 'approved';
  return null;
end $$;

create trigger pictorial_photos_after_write
  after insert or update or delete on public.pictorial_photos
  for each row execute function public.photos_after_write();

-- ---------------------------------------------------------------------------
-- share links (NFR-03)
-- ---------------------------------------------------------------------------

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  pictorial_id uuid not null references public.pictorials (id) on delete cascade,
  token text not null unique check (char_length(token) >= 16),
  ttl_days integer check (ttl_days in (7, 30, 90)), -- null = 만료 없음
  expires_at timestamptz,
  password_hash text,
  has_password boolean generated always as (password_hash is not null) stored,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
  -- TODO(출시 전, NFR-02): 열람자 식별 워터마크용 열람 기록(share_link_views)
);

-- 화보당 살아 있는 링크는 하나. 재발급하면 이전 링크는 revoked_at 이 찍힌다.
create unique index share_links_one_active on public.share_links (pictorial_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- leads / reports / audit (나중 슬라이스가 채운다)
-- ---------------------------------------------------------------------------

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete cascade,
  pictorial_id uuid references public.pictorials (id) on delete set null,
  name text not null check (char_length(name) between 1 and 50),
  contact text not null check (char_length(contact) between 1 and 100),
  message text not null default '' check (char_length(message) <= 2000),
  consent_third_party boolean not null check (consent_third_party),
  read_at timestamptz,
  created_at timestamptz not null default now()
  -- TODO(리드 슬라이스): insert 는 rpc(submit_lead) 로, 파트너 멤버 select 정책, 알림
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  pictorial_id uuid references public.pictorials (id) on delete set null,
  reporter_id uuid references auth.users (id) on delete set null,
  reason text not null check (reason in ('unauthorized', 'minor', 'guideline')),
  status text not null default 'open' check (status in ('open', 'restored', 'purged')),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
  -- TODO(운영 슬라이스): rpc(submit_report) 가 pictorials.hidden = true 를 즉시 세팅, 운영자 큐
);

-- NFR-07. 화보가 지워져도 기록은 남도록 pictorial_id 에 FK 를 걸지 않는다.
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  pictorial_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
create index audit_log_pictorial_idx on public.audit_log (pictorial_id, at desc);

create or replace function public.audit(p_action text, p_pictorial uuid, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, pictorial_id, action, detail)
  values (auth.uid(), p_pictorial, p_action, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public.audit(text, uuid, jsonb) from public, anon, authenticated;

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
        jsonb_build_object('from', old.visibility, 'to', new.visibility, 'review', new.review));
    end if;
    if new.review is distinct from old.review then
      perform public.audit('pictorial.review', new.id, jsonb_build_object('from', old.review, 'to', new.review));
    end if;
    if new.partner_consent is distinct from old.partner_consent then
      perform public.audit('pictorial.partner_consent', new.id, jsonb_build_object('consent', new.partner_consent));
    end if;
    if new.hidden is distinct from old.hidden then
      perform public.audit('pictorial.hidden', new.id, jsonb_build_object('hidden', new.hidden));
    end if;
  end if;
  return null;
end $$;

create trigger pictorials_audit
  after insert or update or delete on public.pictorials
  for each row execute function public.pictorials_audit();

-- ---------------------------------------------------------------------------
-- privileges: 기본 ALL 회수 → 필요한 것만
-- ---------------------------------------------------------------------------

revoke all on public.profiles, public.partners, public.invite_codes, public.pictorials,
  public.pictorial_photos, public.share_links, public.leads, public.reports, public.audit_log
  from anon, authenticated;

grant select (id, display_name) on public.profiles to anon, authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select on public.partners to anon, authenticated;

-- 사용자가 직접 쓸 수 있는 칸만. verified / partner_id / review / hidden / owner_id 는 못 쓴다.
grant select on public.pictorials to anon, authenticated;
grant insert (id, title, subtitle, theme, period, template, visibility, partner_consent, series_prev_id, blocks)
  on public.pictorials to authenticated;
-- 1차 뼈대에서 만든 뒤 바꿀 수 있는 것은 공개 범위와 파트너 노출 동의뿐.
-- TODO(콘텐츠 편집 슬라이스): 글·블록 수정 권한은 편집 화면과 함께 연다 (승인 해제는 트리거가 처리).
grant update (visibility, partner_consent) on public.pictorials to authenticated;
grant delete on public.pictorials to authenticated;

grant select on public.pictorial_photos to anon, authenticated;
grant insert (id, pictorial_id, position, storage_path, width, height) on public.pictorial_photos to authenticated;
-- 사진 행은 create_pictorial 로만 넣는다. 만든 뒤 바꾸거나 빼는 권한은 아직 없음 (화보 삭제 시 cascade).

-- 공유 링크는 rpc 로만 바꾼다. 주인은 읽기만 (password_hash 는 못 읽는다).
grant select (id, pictorial_id, token, ttl_days, expires_at, has_password, revoked_at, created_at)
  on public.share_links to authenticated;

-- invite_codes, leads, reports, audit_log: 클라이언트 권한 없음 (rpc·나중 슬라이스)

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.partners enable row level security;
alter table public.invite_codes enable row level security;
alter table public.pictorials enable row level security;
alter table public.pictorial_photos enable row level security;
alter table public.share_links enable row level security;
alter table public.leads enable row level security;
alter table public.reports enable row level security;
alter table public.audit_log enable row level security;

-- 같은 테이블을 정책 안에서 다시 읽으면 RLS 가 무한 재귀하므로 definer 함수로 확인한다
create or replace function public.owns_pictorial(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pictorials where id = pid and owner_id = auth.uid());
$$;

-- profiles: 내 것, 또는 공개 화보 주인의 이름
create policy profiles_select on public.profiles for select to anon, authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.pictorials p
      where p.owner_id = profiles.id and p.visibility = 'public' and p.review = 'approved' and not p.hidden
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy partners_select on public.partners for select to anon, authenticated using (true);

-- pictorials
create policy pictorials_select on public.pictorials for select to anon, authenticated
  using (
    owner_id = (select auth.uid())
    or (visibility = 'public' and review = 'approved' and not hidden)
  );
create policy pictorials_insert on public.pictorials for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (series_prev_id is null or public.owns_pictorial(series_prev_id))
  );
create policy pictorials_update on public.pictorials for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy pictorials_delete on public.pictorials for delete to authenticated
  using (owner_id = (select auth.uid()));

-- photos: 부모 화보를 읽을 수 있으면 읽고, 주인이면 쓴다
create policy photos_select on public.pictorial_photos for select to anon, authenticated
  using (exists (select 1 from public.pictorials p where p.id = pictorial_id));
create policy photos_insert on public.pictorial_photos for insert to authenticated
  with check (
    exists (select 1 from public.pictorials p where p.id = pictorial_id and p.owner_id = (select auth.uid()))
    and storage_path ~ ('^' || (select auth.uid())::text || '/' || pictorial_id::text
                        || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  );
-- share links: 주인만 읽는다
create policy share_links_select on public.share_links for select to authenticated
  using (exists (select 1 from public.pictorials p where p.id = pictorial_id and p.owner_id = (select auth.uid())));

-- TODO(운영 슬라이스): is_admin() 기반 심사·신고·감사 로그 정책

-- ---------------------------------------------------------------------------
-- RPC: 초대코드
-- ---------------------------------------------------------------------------

-- 확인만 한다 (소모하지 않음). 존재 여부와 파트너 이름만 돌려준다.
-- TODO(출시 전): 무차별 대입 방지용 시도 횟수 제한
create or replace function public.check_invite_code(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c record;
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'auth_required');
  end if;
  select ic.used_at, pt.id as partner_id, pt.name, pt.kind into c
  from public.invite_codes ic join public.partners pt on pt.id = ic.partner_id
  where ic.code = upper(btrim(p_code));
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if c.used_at is not null then
    return jsonb_build_object('status', 'used');
  end if;
  return jsonb_build_object('status', 'ok', 'partner', jsonb_build_object('id', c.partner_id, 'name', c.name, 'kind', c.kind));
end $$;

-- ---------------------------------------------------------------------------
-- RPC: 화보 만들기 (화보 + 사진 + 초대코드를 한 트랜잭션으로)
-- ---------------------------------------------------------------------------

-- p 모양:
-- { id, title, subtitle, theme, period, template, visibility, blocks, series_prev_id,
--   partner_consent, invite_code, photos: [{ id, storage_path, width, height }] }
-- security invoker: RLS·컬럼 권한이 그대로 적용된다. 초대코드 반영만 definer 함수(_apply_invite_code)가 한다.
create or replace function public._apply_invite_code(p_pictorial uuid, p_code text, p_consent boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_partner uuid;
begin
  if not exists (select 1 from public.pictorials where id = p_pictorial and owner_id = auth.uid()) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  update public.invite_codes
     set used_at = now(), used_by = auth.uid(), pictorial_id = p_pictorial
   where code = upper(btrim(p_code)) and used_at is null
  returning partner_id into v_partner;
  if v_partner is null then
    raise exception 'invite_code_invalid' using errcode = 'P0001';
  end if;
  update public.pictorials
     set partner_id = v_partner, verified = true, partner_consent = coalesce(p_consent, false)
   where id = p_pictorial;
  perform public.audit('invite_code.redeem', p_pictorial, jsonb_build_object('partner_id', v_partner));
end $$;
revoke all on function public._apply_invite_code(uuid, text, boolean) from public, anon;
grant execute on function public._apply_invite_code(uuid, text, boolean) to authenticated;

create or replace function public.create_pictorial(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  v_photos jsonb := coalesce(p -> 'photos', '[]'::jsonb);
  v_n int;
  ph jsonb;
  i int := 0;
begin
  if v_uid is null then
    raise exception 'auth_required' using errcode = '42501';
  end if;
  if jsonb_typeof(v_photos) <> 'array' then
    raise exception 'photos_invalid' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(v_photos);
  if v_n < 3 or v_n > 20 then
    raise exception 'photo_count' using errcode = '22023';
  end if;

  insert into public.pictorials (id, title, subtitle, theme, period, template, visibility, blocks, series_prev_id)
  values (
    v_id,
    btrim(coalesce(p ->> 'title', '')),
    btrim(coalesce(p ->> 'subtitle', '')),
    btrim(coalesce(p ->> 'theme', '')),
    btrim(coalesce(p ->> 'period', '')),
    coalesce(p ->> 'template', 'cover'),
    coalesce(p ->> 'visibility', 'private'),
    coalesce(p -> 'blocks', '[]'::jsonb),
    nullif(p ->> 'series_prev_id', '')::uuid
  );

  for ph in select * from jsonb_array_elements(v_photos) loop
    -- 업로드가 실제로 끝났는지(축소본이 있는지) 확인
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'photos' and o.name = (ph ->> 'storage_path') || '/display.jpg'
    ) then
      raise exception 'photo_missing' using errcode = '22023';
    end if;
    insert into public.pictorial_photos (id, pictorial_id, position, storage_path, width, height)
    values (
      coalesce((ph ->> 'id')::uuid, gen_random_uuid()),
      v_id, i, ph ->> 'storage_path',
      nullif(ph ->> 'width', '')::int, nullif(ph ->> 'height', '')::int
    );
    i := i + 1;
  end loop;

  if nullif(btrim(coalesce(p ->> 'invite_code', '')), '') is not null then
    perform public._apply_invite_code(v_id, p ->> 'invite_code', coalesce((p ->> 'partner_consent')::boolean, false));
  end if;

  if (p ->> 'visibility') = 'link' then
    perform public.ensure_share_link(v_id);
  end if;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- RPC: 공유 링크
-- ---------------------------------------------------------------------------

create or replace function public._new_token() returns text
language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_');
$$;
revoke all on function public._new_token() from public, anon, authenticated;

create or replace function public._assert_owner(p_pictorial uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.pictorials where id = p_pictorial and owner_id = auth.uid()
  ) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
end $$;
revoke all on function public._assert_owner(uuid) from public, anon, authenticated;

-- 살아 있는 링크가 없으면 만든다 (기본 30일).
create or replace function public.ensure_share_link(p_pictorial uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public._assert_owner(p_pictorial);
  select id into v_id from public.share_links where pictorial_id = p_pictorial and revoked_at is null;
  if v_id is null then
    insert into public.share_links (pictorial_id, token, ttl_days, expires_at)
    values (p_pictorial, public._new_token(), 30, now() + interval '30 days')
    returning id into v_id;
    perform public.audit('share_link.create', p_pictorial, '{}'::jsonb);
  end if;
  return v_id;
end $$;

-- 재발급: 이전 링크를 무효화하고 같은 설정(만료 기간·비밀번호)으로 새 토큰을 만든다.
create or replace function public.reissue_share_link(p_pictorial uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ttl integer := 30;
  v_hash text;
  v_id uuid;
begin
  perform public._assert_owner(p_pictorial);
  update public.share_links set revoked_at = now()
   where pictorial_id = p_pictorial and revoked_at is null
  returning ttl_days, password_hash into v_ttl, v_hash;
  if not found then
    v_ttl := 30;
    v_hash := null;
  end if;
  insert into public.share_links (pictorial_id, token, ttl_days, expires_at, password_hash)
  values (
    p_pictorial, public._new_token(), v_ttl,
    case when v_ttl is null then null else now() + make_interval(days => v_ttl) end,
    v_hash
  )
  returning id into v_id;
  perform public.audit('share_link.reissue', p_pictorial, '{}'::jsonb);
  return v_id;
end $$;

-- 만료 바꾸기: 지금부터 N일 (null = 만료 없음)
create or replace function public.set_share_link_expiry(p_pictorial uuid, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._assert_owner(p_pictorial);
  if p_days is not null and p_days not in (7, 30, 90) then
    raise exception 'ttl_invalid' using errcode = '22023';
  end if;
  update public.share_links
     set ttl_days = p_days,
         expires_at = case when p_days is null then null else now() + make_interval(days => p_days) end
   where pictorial_id = p_pictorial and revoked_at is null;
  perform public.audit('share_link.expiry', p_pictorial, jsonb_build_object('ttl_days', p_days));
end $$;

-- 비밀번호 걸기/풀기 (null 이면 풂). 해시는 bcrypt.
create or replace function public.set_share_link_password(p_pictorial uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._assert_owner(p_pictorial);
  if p_password is not null and (char_length(p_password) < 4 or char_length(p_password) > 64) then
    raise exception 'password_invalid' using errcode = '22023';
  end if;
  update public.share_links
     set password_hash = case when p_password is null then null
                              else extensions.crypt(p_password, extensions.gen_salt('bf', 10)) end
   where pictorial_id = p_pictorial and revoked_at is null;
  perform public.audit('share_link.password', p_pictorial, jsonb_build_object('on', p_password is not null));
end $$;

-- 링크로 열기. 누구나 부를 수 있다.
-- 링크가 없거나 무효·만료됐거나, 화보가 '링크 공유'가 아니거나 비노출이면 전부 'invalid' 하나로 답한다
-- (어떤 이유인지 흘리지 않음).
-- TODO(출시 전): 비밀번호 시도 횟수 제한, 열람 기록(NFR-02 워터마크용)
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
    'partner', (select jsonb_build_object('name', name, 'area', area, 'price_range', price_range, 'kind', kind)
                  from public.partners where id = p.partner_id),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'width', ph.width, 'height', ph.height)
                       order by ph.position)
        from public.pictorial_photos ph where ph.pictorial_id = p.id
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.ensure_share_link(uuid), public.reissue_share_link(uuid),
  public.set_share_link_expiry(uuid, integer), public.set_share_link_password(uuid, text),
  public.check_invite_code(text), public.create_pictorial(jsonb)
  from public, anon;
grant execute on function public.ensure_share_link(uuid), public.reissue_share_link(uuid),
  public.set_share_link_expiry(uuid, integer), public.set_share_link_password(uuid, text),
  public.check_invite_code(text), public.create_pictorial(jsonb)
  to authenticated;
revoke all on function public.resolve_share_link(text, text) from public;
grant execute on function public.resolve_share_link(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage: 비공개 버킷 photos
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 31457280, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 공개 화보의 축소본·썸네일인지 (원본은 절대 아님)
create or replace function public.photo_object_is_public(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
begin
  if array_length(parts, 1) <> 4 or parts[4] not in ('display.jpg', 'thumb.jpg')
     or parts[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (
    select 1 from public.pictorials p
    where p.id = parts[2]::uuid and p.owner_id::text = parts[1]
      and p.visibility = 'public' and p.review = 'approved' and not p.hidden
  );
end $$;

create policy photos_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- 이미 만들어진 화보의 사진 파일은 덮어쓰거나 지울 수 없다 (승인 뒤 바꿔치기 방지).
-- 덮어쓰기·지우기는 만들기 전(초안) 또는 화보 행을 지운 뒤에만 된다.
create or replace function public.photo_object_locked(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
begin
  if coalesce(parts[2], '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (select 1 from public.pictorials where id = parts[2]::uuid);
end $$;

create policy photos_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text
         and not public.photo_object_locked(name));
create policy photos_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text
         and not public.photo_object_locked(name));
-- 읽기(=서명 URL 만들기): 주인은 자기 폴더, 그 외에는 공개 화보의 축소본만.
-- 링크 공유본은 토큰 검증 뒤 서버가 service role 로 축소본만 서명한다 (src/lib/photos.ts).
create policy photos_select on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'photos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.photo_object_is_public(name))
  );
