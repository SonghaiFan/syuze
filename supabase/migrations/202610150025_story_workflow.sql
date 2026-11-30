-- Versioned narrative objects. Originals remain in capture_assets/capture_media.
create table public.story_nodes (
 id uuid primary key,
 project_id uuid not null references public.projects(id),
 kind text not null check(kind in ('fragment','plot','chapter','memoir')),
 title text not null check(length(title) between 1 and 300),
 folder_id uuid references public.folders(id),
 origin_folder_id uuid references public.folders(id),
 x double precision not null default -360, y double precision not null default 0,
 version bigint not null default 1,
 adopted_revision_id uuid,
 created_at timestamptz not null default now(),
 unique(project_id,id)
);
create unique index one_plot_per_development_folder on public.story_nodes(origin_folder_id) where kind='plot';
create unique index one_memoir_per_project on public.story_nodes(project_id) where kind='memoir';
create table public.story_revisions (
 id uuid primary key,
 project_id uuid not null,
 node_id uuid not null,
 body text not null check(length(body) between 1 and 200000),
 source text not null check(source in ('demo','human')),
 sources jsonb not null check(jsonb_typeof(sources)='array'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key(project_id,node_id) references public.story_nodes(project_id,id),
 unique(node_id,id)
);
alter table public.story_nodes add foreign key(id,adopted_revision_id) references public.story_revisions(node_id,id) deferrable initially deferred;
alter table public.story_nodes enable row level security;
alter table public.story_revisions enable row level security;
create policy member_read on public.story_nodes for select to authenticated using(public.is_project_member(project_id));
create policy member_read on public.story_revisions for select to authenticated using(public.is_project_member(project_id));
grant select on public.story_nodes,public.story_revisions to authenticated;

-- One command/receipt covers creation, candidate revision, adoption, or layout.
-- Source snapshots are assembled on the server, never trusted from the client.
create function public.write_story(target_project uuid, command_id uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 n public.story_nodes; r public.story_revisions; receipt public.command_receipts;
 nid uuid:=(payload->>'id')::uuid; op text:=payload->>'op'; requested_kind text:=payload->>'kind';
 fid uuid; origin uuid; rid uuid; item jsonb; snap jsonb:='[]'; source_node public.story_nodes;
 capture public.capture_assets; hash text; result jsonb; expected bigint; coords_x double precision; coords_y double precision;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then
  raise exception 'Editor permission required' using errcode='42501';
 end if;
 -- Serialize commands per project, including duplicate creation and receipt recovery.
 perform 1 from public.projects where id=target_project for update;
 hash:=encode(extensions.digest(payload::text,'sha256'),'hex');
 select * into receipt from public.command_receipts c where c.project_id=target_project and c.actor_id=auth.uid() and c.command_id=write_story.command_id;
 if found then
  if receipt.operation<>'write_story' or receipt.request_hash<>hash then raise exception 'Command id reused'; end if;
  return receipt.result;
 end if;
 if command_id is null or nid is null or op is null or op not in ('create','revise','adopt','move') then raise exception 'Invalid story command'; end if;
 if op='create' then
  if requested_kind is null or requested_kind not in ('fragment','plot','chapter','memoir') then raise exception 'Invalid story kind'; end if;
  origin:=(payload->>'originFolderId')::uuid;
  if requested_kind='plot' and not exists(select 1 from public.folders where id=origin and project_id=target_project and stage='development') then raise exception 'Choose a Development folder'; end if;
  if requested_kind<>'plot' and origin is not null then raise exception 'Only plots have an origin folder'; end if;
  insert into public.story_nodes(id,project_id,kind,title,origin_folder_id,y)
   values(nid,target_project,requested_kind,trim(payload->>'title'),origin,(select count(*)*220 from public.story_nodes where project_id=target_project and story_nodes.kind=requested_kind)) returning * into n;
 else
  select * into n from public.story_nodes where id=nid and project_id=target_project for update;
  if not found then raise exception 'Story not found'; end if;
  expected:=(payload->>'version')::bigint;
  if expected is null or expected<>n.version then raise exception 'STORY_CONFLICT: reload shared version; your draft is retained' using errcode='40001'; end if;
 end if;
 if op in ('create','revise') then
  if payload->>'source' is null or payload->>'source' not in ('demo','human') then raise exception 'Invalid revision source'; end if;
  if jsonb_typeof(payload->'sources') is distinct from 'array' or jsonb_array_length(payload->'sources') not between 1 and 200 then raise exception 'Choose 1 to 200 sources'; end if;
  if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(payload->'sources')) then raise exception 'Duplicate sources'; end if;
  for item in select value from jsonb_array_elements(payload->'sources') loop
   if n.kind='fragment' then
    select * into capture from public.capture_assets where id=(item->>'id')::uuid and project_id=target_project;
    if not found then raise exception 'Source asset not found'; end if;
    if (select count(*) from public.capture_media where capture_id=capture.id)<capture.expected_media then raise exception 'Wait for all original attachments to sync'; end if;
    snap:=snap||jsonb_build_array(jsonb_build_object('id',capture.id,'kind','asset','note',capture.note,
      'media',coalesce((select jsonb_agg(jsonb_build_object('asset_id',asset_id,'position',position) order by position) from public.capture_media where capture_id=capture.id),'[]')));
   else
    select * into source_node from public.story_nodes where id=(item->>'id')::uuid and project_id=target_project;
    if not found or source_node.kind<>(case n.kind when 'plot' then 'fragment' when 'chapter' then 'plot' else 'chapter' end) then raise exception 'Invalid source stage'; end if;
    rid:=(item->>'revisionId')::uuid;
    if rid is null or not exists(select 1 from public.story_revisions where id=rid and node_id=source_node.id) then raise exception 'Choose a saved source revision'; end if;
    if n.kind='plot' and source_node.folder_id is distinct from n.origin_folder_id then raise exception 'Plot sources must belong to its Development folder'; end if;
    snap:=snap||jsonb_build_array(jsonb_build_object('id',source_node.id,'kind',source_node.kind,'title',source_node.title,'revisionId',rid));
   end if;
  end loop;
  rid:=gen_random_uuid();
  insert into public.story_revisions(id,project_id,node_id,body,source,sources,created_by)
    values(rid,target_project,n.id,payload->>'body',payload->>'source',snap,auth.uid());
  -- Creation adopts the initial demo. Subsequent generation is only a candidate.
  update public.story_nodes set title=trim(payload->>'title'),version=version+1,
    adopted_revision_id=case when op='create' then rid else adopted_revision_id end where id=n.id;
 elsif op='adopt' then
  rid:=(payload->>'revisionId')::uuid;
  select * into r from public.story_revisions where id=rid and node_id=n.id;
  if not found then raise exception 'Revision not found'; end if;
  update public.story_nodes set adopted_revision_id=rid,version=version+1 where id=n.id;
 elsif op='move' then
  fid:=(payload->>'folderId')::uuid;
  if n.kind not in ('fragment','plot') or (fid is not null and not exists(select 1 from public.folders where id=fid and project_id=target_project and stage=case n.kind when 'fragment' then 'development' else 'editing' end)) then raise exception 'Invalid stage folder'; end if;
  coords_x:=(payload->>'x')::double precision;coords_y:=(payload->>'y')::double precision;
  if coords_x is null or coords_y is null or not (abs(coords_x)<=100000 and abs(coords_y)<=100000) then raise exception 'Invalid coordinates'; end if;
  update public.story_nodes set folder_id=fid,x=coords_x,y=coords_y,version=version+1 where id=n.id;
 end if;
 select to_jsonb(s) into result from public.story_nodes s where id=n.id;
 perform public.publish_board_change(target_project);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq)
 values(target_project,auth.uid(),command_id,'write_story',hash,result,(select change_seq from public.projects where id=target_project));
 return result;
end $$;
revoke all on function public.write_story(uuid,uuid,jsonb) from public,anon;
grant execute on function public.write_story(uuid,uuid,jsonb) to authenticated;
