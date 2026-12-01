-- Removing a photo unlocks its objects. Path-only hashes can no longer prove
-- that the old approved bytes survive, even if the same row is inserted again.
-- Invalidate the saved approval in the same transaction as *every* row deletion
-- (including direct authenticated DELETE, not just update_pictorial).
-- Text edits and photo reordering still restore approval when reverted.
create or replace function public.photos_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.pictorials
       set approved_content_hash = null, approved_at = null, updated_at = now()
     where id = old.pictorial_id;
  else
    update public.pictorials set updated_at = now()
     where id = new.pictorial_id;
  end if;
  return null;
end $$;
