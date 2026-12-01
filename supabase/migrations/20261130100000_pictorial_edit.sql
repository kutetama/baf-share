-- 화보 내용 편집 (2026-11-30)
--
-- 만든 뒤에는 글·블록·템플릿·사진 구성을 고칠 수 없었다. 편집 화면과 함께 연다.
-- 승인 뒤 내용이 바뀌면 다시 심사하는 규칙은 20261128100000 의 content_hash 트리거가 그대로 지킨다.
--
-- 편집은 update_pictorial RPC 한 번으로 한다. 글과 사진 순서·구성을 같은 트랜잭션에서 바꿔
-- 중간 상태(사진 2장, 승인 지문 어긋남)가 남지 않게 하고, 사진 행은 화보 주인 것만 건드린다.

-- 1) 콘텐츠 칸 update 허용 (verified/partner_id/review/hidden/owner_id 는 여전히 못 씀)
grant update (title, subtitle, theme, period, template, blocks) on public.pictorials to authenticated;

-- 2) 사진 행: 순서 바꾸기와 빼기만. storage_path·화보·크기는 못 바꾼다.
grant update (position) on public.pictorial_photos to authenticated;
grant delete on public.pictorial_photos to authenticated;

create policy photos_update on public.pictorial_photos for update to authenticated
  using (public.owns_pictorial(pictorial_id))
  with check (public.owns_pictorial(pictorial_id));
create policy photos_delete on public.pictorial_photos for delete to authenticated
  using (public.owns_pictorial(pictorial_id));

-- 3) Storage 잠금: '화보 행이 있으면' → '지금 화보에 들어 있는 사진 행이면'
--    그래야 편집에서 사진을 빼고 그 파일을 지울 수 있고, 새 사진을 같은 화보 폴더에 올릴 수 있다.
--    살아 있는 사진의 display/thumb 를 덮어쓰거나 지우는 것은 여전히 막힌다 (승인 뒤 바꿔치기 방지).
create or replace function public.photo_object_locked(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if array_length(parts, 1) <> 4
     or parts[4] !~ '^(original|display\.jpg|thumb\.jpg)$'
     or parts[2] !~ ('^' || v_uuid || '$')
     or parts[3] !~ ('^' || v_uuid || '$') then
    return false;
  end if;
  return exists (
    select 1 from public.pictorial_photos
    where storage_path = parts[1] || '/' || parts[2] || '/' || parts[3]
  );
end $$;

-- 4) 편집 RPC: 글·사진 구성을 한 트랜잭션에서 바꾼다.
--    사진 목록은 화면에 보이는 순서대로 온다. 기존 사진은 행의 storage_path 를 그대로 쓰고 position 만 바꾸며,
--    새 사진(id 가 아직 화보에 없음)은 내 폴더 경로 + 축소본 존재를 확인한 뒤 넣는다.
--    목록에 없는 기존 사진 행은 지운다 (파일은 서버 액션이 RPC 뒤에 지운다 — 그때 잠금이 풀려 있다).
create or replace function public.update_pictorial(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := (p ->> 'id')::uuid;
  v_photos jsonb := coalesce(p -> 'photos', '[]'::jsonb);
  v_n int;
  ph jsonb;
  i int := 0;
  keep_ids uuid[] := '{}';
  seen_ids uuid[] := '{}';
  v_photo_id uuid;
  v_dir text;
begin
  if v_uid is null then
    raise exception 'auth_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.pictorials where id = v_id and owner_id = v_uid) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if jsonb_typeof(v_photos) <> 'array' then
    raise exception 'photos_invalid' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(v_photos);
  if v_n < 3 or v_n > 20 then
    raise exception 'photo_count' using errcode = '22023';
  end if;

  update public.pictorials set
    title = btrim(coalesce(p ->> 'title', '')),
    subtitle = btrim(coalesce(p ->> 'subtitle', '')),
    theme = btrim(coalesce(p ->> 'theme', '')),
    period = btrim(coalesce(p ->> 'period', '')),
    template = coalesce(p ->> 'template', 'cover'),
    blocks = coalesce(p -> 'blocks', '[]'::jsonb)
  where id = v_id;

  for ph in select * from jsonb_array_elements(v_photos) loop
    v_photo_id := (ph ->> 'id')::uuid;
    if v_photo_id = any(seen_ids) then
      raise exception 'photo_duplicate' using errcode = '22023';
    end if;
    seen_ids := seen_ids || v_photo_id;
    keep_ids := keep_ids || v_photo_id;

    select storage_path into v_dir
      from public.pictorial_photos where id = v_photo_id and pictorial_id = v_id;

    if v_dir is null then
      -- 이 화보의 사진이 아니다. 다른 화보의 사진 id 를 빌려 오는 것도 막는다.
      if exists (select 1 from public.pictorial_photos where id = v_photo_id) then
        raise exception 'photo_duplicate' using errcode = '22023';
      end if;
      v_dir := v_uid::text || '/' || v_id::text || '/' || v_photo_id::text;
      if (ph ->> 'storage_path') is distinct from v_dir then
        raise exception 'photo_path' using errcode = '22023';
      end if;
      -- 업로드가 실제로 끝났는지(축소본이 있는지) 확인
      if not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'photos' and o.name = v_dir || '/display.jpg'
      ) then
        raise exception 'photo_missing' using errcode = '22023';
      end if;
      insert into public.pictorial_photos (id, pictorial_id, position, storage_path, width, height)
      values (
        v_photo_id, v_id, i, v_dir,
        nullif(ph ->> 'width', '')::int, nullif(ph ->> 'height', '')::int
      );
    else
      update public.pictorial_photos set position = i
       where id = v_photo_id and pictorial_id = v_id;
    end if;
    i := i + 1;
  end loop;

  delete from public.pictorial_photos
   where pictorial_id = v_id and id <> all(keep_ids);
end $$;
revoke all on function public.update_pictorial(jsonb) from public, anon;
grant execute on function public.update_pictorial(jsonb) to authenticated;
