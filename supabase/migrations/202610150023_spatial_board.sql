-- Greenfield board format: native Spatial items, no legacy snapshot conversion.
create table public.spatial_boards (
 project_id uuid primary key references public.projects(id),
 id uuid not null unique default gen_random_uuid(),
 version bigint not null default 1,
 document jsonb not null default '{"schemaVersion":2,"items":[]}'
);
alter table public.spatial_boards enable row level security;
create policy member_read on public.spatial_boards for select to authenticated using(public.is_project_member(project_id));
grant select on public.spatial_boards to authenticated;
create function public.read_spatial_board(target_project uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.spatial_boards%rowtype;
begin
 if not public.is_project_member(target_project) then raise exception 'Project membership required' using errcode='42501'; end if;
 insert into public.spatial_boards(project_id) values(target_project) on conflict do nothing;
 select * into b from public.spatial_boards where project_id=target_project;
 return jsonb_build_object('id',b.id,'version',b.version,'document',b.document);
end $$;
create function public.save_spatial_board(target_project uuid,expected_version bigint,command_id uuid,document jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.spatial_boards%rowtype; receipt public.command_receipts%rowtype; hash text; entry jsonb; result jsonb;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501'; end if;
 perform public.read_spatial_board(target_project);
 select * into b from public.spatial_boards where project_id=target_project for update;
 hash:=encode(extensions.digest(document::text||expected_version::text,'sha256'),'hex');
 select * into receipt from public.command_receipts r where r.project_id=target_project and r.actor_id=auth.uid() and r.command_id=save_spatial_board.command_id;
 if found then
  if receipt.operation<>'save_spatial_board' or receipt.request_hash is distinct from hash then raise exception 'Command id reused'; end if;
  return receipt.result;
 end if;
 if expected_version is null or expected_version<>b.version then raise exception 'BOARD_CONFLICT' using errcode='40001'; end if;
 if command_id is null or document->>'schemaVersion' is distinct from '2' or jsonb_typeof(document->'items') is distinct from 'array' or octet_length(document::text)>8000000 then raise exception 'Invalid Spatial document'; end if;
 if jsonb_array_length(document->'items')>20000 or (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(document->'items')) then raise exception 'Duplicate or oversized items'; end if;
 for entry in select value from jsonb_array_elements(document->'items') loop
  if jsonb_typeof(entry->'id') is distinct from 'string' or length(entry->>'id') not between 1 and 256 or entry->>'id' like 'capture:%' or entry->>'id' like 'folder:%'
   or coalesce(entry->>'type','') not in ('sticky','note') or entry ?| array['captureId','assetId','src','audioUrl','domainFolderId']
   or jsonb_typeof(entry->'text') is distinct from 'string' or length(entry->>'text')>200000
   or jsonb_typeof(entry->'title') is distinct from 'string' or length(entry->>'title')>1000
   or jsonb_typeof(entry->'x') is distinct from 'number' or jsonb_typeof(entry->'y') is distinct from 'number'
   or abs((entry->>'x')::numeric)>100000 or abs((entry->>'y')::numeric)>100000
   or jsonb_typeof(entry->'width') is distinct from 'number' or jsonb_typeof(entry->'height') is distinct from 'number'
   or (entry->>'width')::numeric not between 1 and 10000 or (entry->>'height')::numeric not between 1 and 10000 then raise exception 'Invalid Spatial item'; end if;
  if entry->>'folderId' is not null and not exists(select 1 from public.folders where project_id=target_project and 'folder:'||id::text=entry->>'folderId' and stage='assets') then raise exception 'Invalid folder'; end if;
 end loop;
 update public.spatial_boards set document=save_spatial_board.document,version=version+1 where project_id=target_project;
 perform public.publish_board_change(target_project);
 result:=public.read_spatial_board(target_project);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq)
 values(target_project,auth.uid(),command_id,'save_spatial_board',hash,result,(select change_seq from public.projects where id=target_project));
 return result;
end $$;
revoke all on function public.read_spatial_board(uuid),public.save_spatial_board(uuid,bigint,uuid,jsonb) from public,anon;
grant execute on function public.read_spatial_board(uuid),public.save_spatial_board(uuid,bigint,uuid,jsonb) to authenticated;
-- Retire browser access to the old format. Historical SQL remains for audit only.
revoke execute on function public.read_board(uuid),public.save_board(uuid,bigint,uuid,jsonb) from authenticated;
