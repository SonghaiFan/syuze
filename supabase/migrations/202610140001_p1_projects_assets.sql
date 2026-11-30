create table public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Family memories',
  subject_name text,
  created_by uuid not null references auth.users(id) on delete restrict,
  locale text not null default 'en',
  timezone text not null default 'Australia/Melbourne',
  ai_enabled boolean not null default false,
  status text not null default 'active' check (status in ('active', 'archived', 'deleting')),
  change_seq bigint not null default 0 check (change_seq >= 0),
  version bigint not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('owner', 'editor', 'contributor', 'viewer')),
  joined_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (project_id, user_id)
);
create index project_members_user_active_idx on public.project_members(user_id, project_id) where revoked_at is null;

create table public.project_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  token_hash text not null unique,
  role text not null check (role in ('editor', 'contributor', 'viewer')),
  created_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id) on delete restrict,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  kind text not null check (kind in ('audio', 'image', 'text')),
  title text,
  original_text text,
  created_by uuid not null references auth.users(id) on delete restrict,
  client_capture_id uuid not null,
  captured_at timestamptz,
  state text not null default 'uploading' check (state in ('uploading', 'verifying', 'ready', 'failed', 'deleting', 'deleted', 'missing')),
  capture_context jsonb not null default '{}'::jsonb check (jsonb_typeof(capture_context) = 'object'),
  deleted_at timestamptz,
  version bigint not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, client_capture_id),
  check (kind <> 'text' or original_text is not null)
);
create index assets_project_created_idx on public.assets(project_id, created_at desc, id);

create table public.asset_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  asset_id uuid not null,
  variant text not null check (variant in ('original', 'thumbnail', 'playback')),
  bucket text not null default 'fabula-assets',
  object_key text not null,
  mime_type text not null,
  byte_size bigint not null check (byte_size >= 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  duration_ms bigint check (duration_ms is null or duration_ms >= 0),
  width integer check (width is null or width >= 0),
  height integer check (height is null or height >= 0),
  state text not null default 'verified' check (state in ('pending', 'verified', 'deleting', 'deleted', 'missing')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (project_id, asset_id) references public.assets(project_id, id) on delete restrict,
  unique (bucket, object_key),
  unique (project_id, asset_id, id)
);
create unique index asset_files_one_original_idx on public.asset_files(project_id, asset_id) where variant = 'original';
create index asset_files_asset_idx on public.asset_files(project_id, asset_id);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  type text not null check (type in ('verify_upload', 'cleanup_upload', 'transcribe')),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'blocked', 'cancelled')),
  dedupe_key text not null,
  input_refs jsonb not null default '{}'::jsonb,
  output_refs jsonb,
  created_by uuid references auth.users(id) on delete restrict,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts > 0),
  run_after timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  progress integer check (progress is null or progress between 0 and 100),
  error_code text,
  error_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, dedupe_key)
);

create table public.project_events (
  project_id uuid not null references public.projects(id) on delete restrict,
  seq bigint not null,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  entity_version bigint,
  actor_id uuid references auth.users(id) on delete restrict,
  visibility text not null default 'members' check (visibility in ('members', 'editors')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  primary key (project_id, seq)
);

create table public.command_receipts (
  project_id uuid not null references public.projects(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  command_id uuid not null,
  operation text not null,
  request_hash text not null,
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  project_seq bigint not null,
  created_at timestamptz not null default now(),
  primary key (project_id, actor_id, command_id)
);

create or replace function public.is_project_member(target_project uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.project_members m where m.project_id = target_project
    and m.user_id = (select auth.uid()) and m.revoked_at is null
); $$;

create or replace function public.is_project_contributor(target_project uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.project_members m where m.project_id = target_project
    and m.user_id = (select auth.uid()) and m.revoked_at is null
    and m.role in ('owner', 'editor', 'contributor')
); $$;

create or replace function public.create_personal_project(project_title text default 'Family memories')
returns table(id uuid, title text) language plpgsql security definer set search_path = ''
as $$
declare caller_id uuid := (select auth.uid()); project_row public.projects%rowtype;
begin
  if caller_id is null then raise exception 'Authentication required'; end if;
  select p.* into project_row from public.projects p join public.project_members m on m.project_id = p.id
  where m.user_id = caller_id and m.role = 'owner' and m.revoked_at is null and p.status = 'active'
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

create or replace function public.create_asset(
  target_project uuid, asset_kind text, capture_id uuid, asset_title text default null,
  context jsonb default '{}'::jsonb, capture_time timestamptz default null
)
returns setof public.assets language plpgsql security definer set search_path = ''
as $$
declare caller_id uuid := (select auth.uid()); asset_row public.assets%rowtype;
begin
  if caller_id is null or not public.is_project_contributor(target_project) then
    raise exception 'Project contribution permission required' using errcode = '42501';
  end if;
  if asset_kind not in ('audio', 'image') then raise exception 'Unsupported uploaded asset kind'; end if;
  insert into public.assets(project_id, kind, title, created_by, client_capture_id, captured_at, state, capture_context)
  values (target_project, asset_kind, left(asset_title, 160), caller_id, capture_id, capture_time, 'uploading', coalesce(context, '{}'::jsonb))
  on conflict (project_id, client_capture_id) do update set updated_at = now()
  returning * into asset_row;
  if asset_row.created_by <> caller_id then raise exception 'Capture id belongs to another user' using errcode = '42501'; end if;
  return next asset_row;
end;
$$;

create or replace function public.complete_asset_upload(
  target_asset uuid, object_key text, file_mime text, file_bytes bigint,
  file_sha256 text default null, audio_duration_ms bigint default null,
  image_width integer default null, image_height integer default null
)
returns setof public.assets language plpgsql security definer set search_path = ''
as $$
declare asset_row public.assets%rowtype; object_exists boolean; next_seq bigint;
begin
  select a.* into asset_row from public.assets a
  where a.id = target_asset and public.is_project_contributor(a.project_id) for update;
  if not found then raise exception 'Asset not found' using errcode = 'P0002'; end if;
  if object_key <> asset_row.project_id::text || '/' || asset_row.id::text || '/original' then
    raise exception 'Object key does not match asset';
  end if;
  select exists(select 1 from storage.objects o where o.bucket_id = 'fabula-assets' and o.name = object_key) into object_exists;
  if not object_exists then raise exception 'Uploaded file is not present in private storage'; end if;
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

revoke all on function public.is_project_member(uuid) from public, anon;
revoke all on function public.is_project_contributor(uuid) from public, anon;
revoke all on function public.create_personal_project(text) from public, anon;
revoke all on function public.create_asset(uuid, text, uuid, text, jsonb, timestamptz) from public, anon;
revoke all on function public.complete_asset_upload(uuid, text, text, bigint, text, bigint, integer, integer) from public, anon;
grant execute on function public.is_project_member(uuid) to authenticated;
grant execute on function public.is_project_contributor(uuid) to authenticated;
grant execute on function public.create_personal_project(text) to authenticated;
grant execute on function public.create_asset(uuid, text, uuid, text, jsonb, timestamptz) to authenticated;
grant execute on function public.complete_asset_upload(uuid, text, text, bigint, text, bigint, integer, integer) to authenticated;

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;
alter table public.assets enable row level security;
alter table public.asset_files enable row level security;
alter table public.jobs enable row level security;
alter table public.project_events enable row level security;
alter table public.command_receipts enable row level security;

create policy "members read projects" on public.projects for select to authenticated using (public.is_project_member(id));
create policy "members read members" on public.project_members for select to authenticated using (public.is_project_member(project_id));
create policy "members read invites" on public.project_invites for select to authenticated using (public.is_project_member(project_id));
create policy "members read assets" on public.assets for select to authenticated using (public.is_project_member(project_id));
create policy "members read asset files" on public.asset_files for select to authenticated using (public.is_project_member(project_id));
create policy "members read jobs" on public.jobs for select to authenticated using (public.is_project_member(project_id));
create policy "members read events" on public.project_events for select to authenticated using (public.is_project_member(project_id) and (visibility = 'members' or public.is_project_contributor(project_id)));
create policy "actors read receipts" on public.command_receipts for select to authenticated using (actor_id = (select auth.uid()) and public.is_project_member(project_id));

grant select on public.projects, public.project_members, public.project_invites, public.assets,
  public.asset_files, public.jobs, public.project_events, public.command_receipts to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fabula-assets', 'fabula-assets', false, 52428800, array['audio/*', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "project members read media" on storage.objects for select to authenticated
  using (bucket_id = 'fabula-assets' and public.is_project_member(split_part(name, '/', 1)::uuid));
create policy "contributors upload media" on storage.objects for insert to authenticated
  with check (bucket_id = 'fabula-assets' and public.is_project_contributor(split_part(name, '/', 1)::uuid));
create policy "contributors replace media" on storage.objects for update to authenticated
  using (bucket_id = 'fabula-assets' and public.is_project_contributor(split_part(name, '/', 1)::uuid))
  with check (bucket_id = 'fabula-assets' and public.is_project_contributor(split_part(name, '/', 1)::uuid));
create policy "editors delete media" on storage.objects for delete to authenticated
  using (bucket_id = 'fabula-assets' and exists (
    select 1 from public.project_members m
    where m.project_id = split_part(name, '/', 1)::uuid and m.user_id = (select auth.uid())
      and m.revoked_at is null and m.role in ('owner', 'editor')
  ));
