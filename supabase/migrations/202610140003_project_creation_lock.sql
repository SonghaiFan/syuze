create unique index projects_one_active_owner_idx
  on public.projects(created_by) where status = 'active';

create or replace function public.create_personal_project(project_title text default 'Family memories')
returns table(id uuid, title text)
language plpgsql security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  project_row public.projects%rowtype;
begin
  if caller_id is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(caller_id::text, 0));
  select p.* into project_row from public.projects p
  where p.created_by = caller_id and p.status = 'active'
  order by p.created_at limit 1;
  if not found then
    insert into public.projects(title, created_by)
    values (left(coalesce(nullif(trim(project_title), ''), 'Family memories'), 160), caller_id)
    returning * into project_row;
    insert into public.project_members(project_id, user_id, role) values (project_row.id, caller_id, 'owner');
  end if;
  return query select project_row.id, project_row.title;
end;
$$;

create or replace function public.complete_asset_upload(
  target_asset uuid, object_key text, file_mime text, file_bytes bigint,
  file_sha256 text default null, audio_duration_ms bigint default null,
  image_width integer default null, image_height integer default null
)
returns setof public.assets
language plpgsql security definer
set search_path = ''
as $$
declare
  asset_row public.assets%rowtype;
  object_exists boolean;
  next_seq bigint;
begin
  select a.* into asset_row from public.assets a
  where a.id = target_asset and public.is_project_contributor(a.project_id) for update;
  if not found then raise exception 'Asset not found' using errcode = 'P0002'; end if;
  if object_key <> asset_row.project_id::text || '/' || asset_row.id::text || '/original' then
    raise exception 'Object key does not match asset';
  end if;
  select exists(select 1 from storage.objects o where o.bucket_id = 'fabula-assets' and o.name = object_key) into object_exists;
  if not object_exists then raise exception 'Uploaded file is not present in private storage'; end if;
  if asset_row.state = 'ready' and exists (
    select 1 from public.asset_files f where f.project_id = asset_row.project_id and f.asset_id = asset_row.id and f.variant = 'original'
  ) then
    return next asset_row;
    return;
  end if;
  if file_bytes <= 0 or file_bytes > 52428800 then raise exception 'File size is outside allowed bounds'; end if;
  if (asset_row.kind = 'image' and file_mime not like 'image/%') or
     (asset_row.kind = 'audio' and file_mime not like 'audio/%') then
    raise exception 'File type does not match asset kind';
  end if;
  insert into public.asset_files(project_id, asset_id, variant, object_key, mime_type, byte_size, sha256, duration_ms, width, height, state, verified_at)
  values (asset_row.project_id, asset_row.id, 'original', object_key, file_mime, file_bytes, file_sha256, audio_duration_ms, image_width, image_height, 'verified', now())
  on conflict (bucket, object_key) do update set mime_type = excluded.mime_type, byte_size = excluded.byte_size,
    sha256 = excluded.sha256, duration_ms = excluded.duration_ms, width = excluded.width, height = excluded.height,
    state = 'verified', verified_at = now();
  update public.assets set state = 'ready', updated_at = now(), version = version + 1
  where id = asset_row.id returning * into asset_row;
  update public.projects set change_seq = change_seq + 1, updated_at = now()
  where id = asset_row.project_id returning change_seq into next_seq;
  insert into public.project_events(project_id, seq, event_type, entity_type, entity_id, entity_version, actor_id, payload)
  values (asset_row.project_id, next_seq, 'asset.ready', 'asset', asset_row.id, asset_row.version, auth.uid(), jsonb_build_object('kind', asset_row.kind));
  return next asset_row;
end;
$$;
