-- 다시 공개할 때의 심사 규칙 (오너 결정 2026-11-28)
--
--   승인받은 뒤 내용이 바뀌었을 때만 다시 심사한다. 내용이 그대로면 다시 공개해도 바로 노출된다.
--
-- 기존 트리거는 "승인 상태에서 내용이 바뀌면 승인을 푼다"는 방식이라, 승인이 한 번 풀리면
-- 무엇이 승인됐었는지 잊어버렸다. 이제는 승인 시점의 내용 지문(approved_content_hash)을 남기고,
-- 현재 내용 지문(content_hash)과 비교해 심사 상태를 정한다.
--
-- 내용 = 커버(템플릿·제목·부제·첫 사진) + 테마·기간 + 이야기 블록 + 사진 순서.
-- 공개 범위·파트너 노출 동의·비노출(신고)은 내용이 아니다.
--
-- 지금은 사용자가 만든 뒤 내용을 바꿀 길이 없다(컬럼 권한). 그래도 운영 도구나 다음 편집 슬라이스가
-- 어떤 경로로 내용을 바꾸든 DB 트리거가 이 규칙을 지킨다.

alter table public.pictorials
  add column content_hash text,
  add column approved_content_hash text,
  add column approved_at timestamptz;

comment on column public.pictorials.content_hash is '현재 내용 지문 (트리거가 계산). 커버·글·블록·사진 순서';
comment on column public.pictorials.approved_content_hash is '마지막으로 승인된 내용 지문. 같으면 다시 공개해도 심사 없이 노출';
comment on column public.pictorials.approved_at is '마지막 승인 시각';

-- 내용 지문. 사진은 pictorial_photos 의 현재 순서를 읽는다.
create or replace function public._content_hash(
  p_id uuid, p_title text, p_subtitle text, p_theme text, p_period text, p_template text, p_blocks jsonb
) returns text
language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'title', p_title, 'subtitle', p_subtitle, 'theme', p_theme, 'period', p_period,
    'template', p_template, 'blocks', p_blocks,
    'photos', coalesce((
      select jsonb_agg(ph.storage_path order by ph.position)
        from public.pictorial_photos ph where ph.pictorial_id = p_id
    ), '[]'::jsonb)
  )::text, 'UTF8')), 'hex');
$$;
revoke all on function public._content_hash(uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;

-- 심사 상태 규칙
--   * review 칸을 직접 바꾸는 건 운영 경로뿐(사용자는 컬럼 권한이 없음).
--       승인 → 지금 내용 지문을 승인 지문으로 남긴다.
--       반려 → 승인 지문을 지운다(운영자가 명시적으로 거절했으므로 예전 내용으로 되돌려도 다시 심사).
--   * 그 밖에 공개 범위나 내용이 바뀌면:
--       내용이 승인 지문과 같으면 → approved (공개 중이면 바로 노출)
--       공개 중인데 다르면       → pending  (반려 사유는 지움)
--       공개가 아니면            → none (반려 상태는 다시 신청할 때까지 유지)
create or replace function public.pictorials_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.content_hash := public._content_hash(new.id, new.title, new.subtitle, new.theme, new.period, new.template, new.blocks);

  if tg_op = 'INSERT' then
    new.approved_content_hash := null;
    new.approved_at := null;
    new.review := case when new.visibility = 'public' then 'pending' else 'none' end;
  elsif new.review is distinct from old.review then
    if new.review = 'approved' then
      new.approved_content_hash := new.content_hash;
      new.approved_at := now();
      new.reject_reason := null;
    elsif new.review = 'rejected' then
      new.approved_content_hash := null;
    end if;
  elsif new.visibility is distinct from old.visibility
        -- old.content_hash 가 null 이면 이 마이그레이션의 백필 (내용이 바뀐 게 아님)
        or (old.content_hash is not null and new.content_hash is distinct from old.content_hash) then
    if new.approved_content_hash is not null and new.content_hash = new.approved_content_hash then
      new.review := 'approved';
    elsif new.visibility = 'public' then
      new.review := 'pending';
      new.reject_reason := null;
    elsif old.review <> 'rejected' then
      new.review := 'none';
    end if;
  end if;

  -- 파트너가 없으면 노출 동의는 의미가 없다
  if new.partner_id is null then
    new.partner_consent := false;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- 사진이 바뀌면(추가·순서·삭제) 화보 행을 건드려 위 트리거가 지문과 심사 상태를 다시 계산하게 한다.
create or replace function public.photos_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.pictorials set updated_at = now()
   where id = case when tg_op = 'DELETE' then old.pictorial_id else new.pictorial_id end;
  return null;
end $$;

-- 이미 있는 화보의 지문을 채운다. 이미 승인된 화보는 지금 내용을 승인된 내용으로 본다.
-- (트리거가 review 를 건드리지 않도록 updated_at 만 바꿔 지문을 계산하게 한다)
update public.pictorials set updated_at = now();
update public.pictorials
   set approved_content_hash = content_hash, approved_at = coalesce(approved_at, updated_at)
 where review = 'approved';

alter table public.pictorials alter column content_hash set not null;
