create or replace function public.create_text_asset(
  target_project uuid,
  capture_id uuid,
  content text,
  asset_title text default null,
  context jsonb default '{}'::jsonb,
  capture_time timestamptz default null
)
returns setof public.assets
language plpgsql security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  asset_row public.assets%rowtype;
  next_seq bigint;
begin
  if caller_id is null or not public.is_project_contributor(target_project) then
    raise exception 'Project contribution permission required' using errcode = '42501';
  end if;
  if length(trim(content)) = 0 or length(content) > 200000 then raise exception 'Text is empty or too long'; end if;

  insert into public.assets(project_id, kind, title, original_text, created_by, client_capture_id, captured_at, state, capture_context)
  values (target_project, 'text', left(asset_title, 160), content, caller_id, capture_id, capture_time, 'ready', coalesce(context, '{}'::jsonb))
  on conflict (project_id, client_capture_id) do nothing
  returning * into asset_row;

  if not found then
    select a.* into asset_row from public.assets a
    where a.project_id = target_project and a.client_capture_id = capture_id and a.created_by = caller_id;
    if not found then raise exception 'Capture id belongs to another user' using errcode = '42501'; end if;
    return next asset_row;
    return;
  end if;

  update public.projects set change_seq = change_seq + 1, updated_at = now()
  where id = asset_row.project_id returning change_seq into next_seq;
  insert into public.project_events(project_id, seq, event_type, entity_type, entity_id, entity_version, actor_id, payload)
  values (asset_row.project_id, next_seq, 'asset.ready', 'asset', asset_row.id, asset_row.version, caller_id, jsonb_build_object('kind', 'text'));
  return next asset_row;
end;
$$;

revoke all on function public.create_text_asset(uuid, uuid, text, text, jsonb, timestamptz) from public, anon;
grant execute on function public.create_text_asset(uuid, uuid, text, text, jsonb, timestamptz) to authenticated;
