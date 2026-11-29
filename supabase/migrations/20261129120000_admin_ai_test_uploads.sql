-- 관리자 테스트 업로드 예외 (2026-11-29 오너 결정, 요구사항 5장 "AI 합성")
--
-- "AI로 생성·합성한 몸 사진은 공개 불가" 규칙은 그대로다. 예외로 관리자(profiles.role = 'admin') 계정은
-- 테스트 목적으로 AI 생성 이미지를 올릴 수 있다. 그래서 주인이 관리자인 화보는 심사 체크리스트의
-- 'ai' 항목을 확인하지 않아도 승인할 수 있다. 그 밖의 화보는 이전과 같이 모든 항목이 필요하다.

-- 이 화보를 승인할 때 확인해야 하는 체크리스트 키. 운영자만 부른다 (심사 화면이 어떤 항목을 보일지 정함).
create or replace function public.admin_required_guideline_keys(p_pictorial uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._assert_admin();
  if exists (
    select 1 from public.pictorials p join public.profiles pr on pr.id = p.owner_id
     where p.id = p_pictorial and pr.role = 'admin'
  ) then
    return array_remove(public.guideline_keys(), 'ai');
  end if;
  return public.guideline_keys();
end $$;
revoke all on function public.admin_required_guideline_keys(uuid) from public, anon;
grant execute on function public.admin_required_guideline_keys(uuid) to authenticated;

-- 심사. 승인은 이 화보에 필요한 체크리스트 항목을 모두 확인했고(모르는 키는 거절),
-- 운영자가 본 내용(지문)이 지금과 같을 때만. 20261129000000 과 달라진 곳은 체크리스트 조건뿐.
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
    if not (public.admin_required_guideline_keys(p.id) <@ coalesce(p_checklist, '{}')
            and coalesce(p_checklist, '{}') <@ public.guideline_keys()) then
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
