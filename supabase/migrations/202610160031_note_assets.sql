-- Greenfield Note Assets: one editable object for phone and desktop text.
-- capture_assets.note stays immutable so phone upload retries remain idempotent.
alter table public.capture_assets add column note_only boolean not null default false;
do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.capture_assets'::regclass and contype='c' and pg_get_constraintdef(oid) like '%expected_media > 0%' loop
  execute format('alter table public.capture_assets drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.capture_assets add constraint capture_has_content check(note_only or length(trim(note))>0 or expected_media>0);
create table public.note_assets (
 capture_id uuid primary key, project_id uuid not null,
 title text not null default '' check(length(title)<=1000), body text not null check(length(body)<=200000),
 version bigint not null default 1,
 presentation jsonb not null default '{}',
 foreign key(project_id,capture_id) references public.capture_assets(project_id,id)
);
alter table public.note_assets enable row level security;
create policy member_read on public.note_assets for select to authenticated using(public.is_project_member(project_id));
grant select on public.note_assets to authenticated;
create function public.capture_note_asset() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if length(trim(new.note))>0 and not new.note_only then
  insert into public.note_assets(capture_id,project_id,body) values(new.id,new.project_id,new.note) on conflict do nothing;
 end if;return new;
end $$;
create trigger capture_note_asset after insert on public.capture_assets for each row execute function public.capture_note_asset();

create function public.save_note_assets(target_project uuid,command_id uuid,notes jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; n public.note_assets; cid uuid; fid uuid; result jsonb:='[]'; receipt public.command_receipts; hash text; appearance jsonb;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform 1 from public.projects where id=target_project for update;
 hash:=encode(extensions.digest(notes::text,'sha256'),'hex');
 select * into receipt from public.command_receipts r where r.project_id=target_project and r.actor_id=auth.uid() and r.command_id=save_note_assets.command_id;
 if found then if receipt.operation<>'save_note_assets' or receipt.request_hash<>hash then raise exception 'Command id reused';end if;return receipt.result->'notes';end if;
 if command_id is null or jsonb_typeof(notes) is distinct from 'array' or jsonb_array_length(notes) not between 1 and 2000 then raise exception 'Invalid notes';end if;
 for item in select value from jsonb_array_elements(notes) loop
  if jsonb_typeof(item->'title') is distinct from 'string' or jsonb_typeof(item->'body') is distinct from 'string' or length(item->>'title')>1000 or length(item->>'body')>200000 or item->>'captureId' is null then raise exception 'Invalid note';end if;
  appearance:=item->'presentation';
  if jsonb_typeof(appearance) is distinct from 'object' or (appearance->>'width') is null or (appearance->>'height') is null or (appearance->>'width')::numeric not between 1 and 10000 or (appearance->>'height')::numeric not between 1 and 10000 then raise exception 'Invalid note size';end if;
  select * into n from public.note_assets where project_id=target_project and capture_id=(item->>'captureId')::uuid;
  if found then
   if (item->>'version')::bigint is distinct from n.version then raise exception 'NOTE_CONFLICT: shared note changed; local text retained' using errcode='40001';end if;
   update public.note_assets set title=item->>'title',body=item->>'body',presentation=appearance,version=version+1 where capture_id=n.capture_id returning * into n;
  else
   if (item->>'version')::bigint is distinct from 0 then raise exception 'Invalid new note identity';end if;
   fid:=(item->>'folderId')::uuid;
   if fid is not null and not exists(select 1 from public.folders where id=fid and project_id=target_project and stage='assets') then raise exception 'Invalid folder';end if;
   if (item->>'x') is null or (item->>'y') is null or abs((item->>'x')::numeric)>100000 or abs((item->>'y')::numeric)>100000 or abs(coalesce((item->>'rotation')::numeric,0))>360 or abs(coalesce((item->>'zIndex')::numeric,0))>1e16 then raise exception 'Invalid note geometry';end if;
   cid:=(item->>'captureId')::uuid;
   insert into public.capture_assets(id,project_id,created_by,folder_id,note,expected_media,captured_at,x,y,note_only)
    values(cid,target_project,auth.uid(),fid,item->>'body',0,now(),(item->>'x')::float8,(item->>'y')::float8,true);
   insert into public.note_assets(capture_id,project_id,title,body,presentation)
    values(cid,target_project,item->>'title',item->>'body',appearance) returning * into n;
   insert into public.capture_item_layouts(project_id,capture_id,item_key,folder_id,x,y,parent_stack,stack_restore,rotation,z_index)
    values(target_project,cid,'note',fid,(item->>'x')::float8,(item->>'y')::float8,item->>'parentStack',nullif(item->'stackRestore','null'::jsonb),coalesce((item->>'rotation')::float8,0),coalesce((item->>'zIndex')::float8,0));
  end if;
  result:=result||jsonb_build_array(to_jsonb(n)||jsonb_build_object('layout',(select to_jsonb(l) from public.capture_item_layouts l where l.capture_id=n.capture_id and l.item_key='note')));
 end loop;
 perform public.publish_board_change(target_project);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq) values(target_project,auth.uid(),command_id,'save_note_assets',hash,jsonb_build_object('notes',result),(select change_seq from public.projects where id=target_project));
 return result;
end $$;
revoke all on function public.capture_note_asset(),public.save_note_assets(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_note_assets(uuid,uuid,jsonb) to authenticated;

-- Snapshot current Note Asset text; never mutate older story revisions.
create or replace function public.write_story(target_project uuid, command_id uuid, payload jsonb) returns jsonb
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
  insert into public.story_nodes(id,project_id,kind,title,origin_folder_id,origin_stack_id,y)
   values(nid,target_project,requested_kind,trim(payload->>'title'),origin,case when requested_kind='fragment' then payload->>'stackId' else null end,(select count(*)*220 from public.story_nodes where project_id=target_project and story_nodes.kind=requested_kind)) returning * into n;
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
    capture.note:=coalesce((select body from public.note_assets where capture_id=capture.id),capture.note);
    if item ? 'itemKeys' and (jsonb_typeof(item->'itemKeys') is distinct from 'array' or jsonb_array_length(item->'itemKeys')=0) then raise exception 'Invalid source items';end if;
    if item ? 'itemKeys' and exists(select 1 from jsonb_array_elements_text(item->'itemKeys') k where not ((k='note' and length(trim(capture.note))>0) or exists(select 1 from public.capture_media m where m.capture_id=capture.id and m.asset_id::text=k))) then raise exception 'Invalid source item';end if;
    if op='create' and n.origin_stack_id is not null and (not (item ? 'itemKeys') or exists(select 1 from jsonb_array_elements_text(item->'itemKeys') k where not exists(select 1 from public.capture_item_layouts l where l.capture_id=capture.id and l.item_key=k and l.parent_stack=n.origin_stack_id))) then raise exception 'Source is not in this stack';end if;
    if (select count(*) from public.capture_media where capture_id=capture.id)<capture.expected_media then raise exception 'Wait for all original attachments to sync'; end if;
    snap:=snap||jsonb_build_array(jsonb_build_object('id',capture.id,'kind','asset','itemKeys',item->'itemKeys','note',case when item->'itemKeys' is null or item->'itemKeys' ? 'note' then capture.note else '' end,
      'media',coalesce((select jsonb_agg(jsonb_build_object('asset_id',asset_id,'position',position) order by position) from public.capture_media where capture_id=capture.id and (item->'itemKeys' is null or item->'itemKeys' ? asset_id::text)),'[]')));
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
  if op='create' and n.kind='fragment' and n.origin_stack_id is not null and exists(select 1 from public.capture_item_layouts l where l.project_id=target_project and l.parent_stack=n.origin_stack_id and not exists(select 1 from jsonb_array_elements(payload->'sources') s where s->>'id'=l.capture_id::text and s->'itemKeys' ? l.item_key)) then raise exception 'Include every stack member';end if;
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


create or replace function public.move_capture_item(target_capture uuid,target_key text,expected_version bigint,target_folder uuid,new_x double precision,new_y double precision)
returns public.capture_item_layouts language plpgsql security definer set search_path='' as $$
declare c public.capture_assets%rowtype; l public.capture_item_layouts%rowtype;
begin
 -- Serialize even first moves, before a layout row exists.
 select * into c from public.capture_assets where id=target_capture for update;
 if c.id is null or not exists(select 1 from public.project_members where project_id=c.project_id and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501'; end if;
 if target_key is null or not ((target_key='note' and exists(select 1 from public.note_assets where capture_id=c.id)) or exists(select 1 from public.assets a where a.project_id=c.project_id and a.id::text=target_key and (a.capture_context->>'capture_id'=c.id::text or exists(select 1 from public.capture_media m where m.capture_id=c.id and m.asset_id=a.id)))) then raise exception 'Invalid asset item'; end if;
 select * into l from public.capture_item_layouts where capture_id=c.id and item_key=target_key;
 if expected_version is null or coalesce(l.version,0)<>expected_version then raise exception 'Layout changed on another device. Try again.' using errcode='40001'; end if;
 if target_folder is not null and not exists(select 1 from public.folders where id=target_folder and project_id=c.project_id and stage='assets') then raise exception 'Invalid folder'; end if;
 if new_x is null or new_y is null or not(new_x between -100000 and 100000 and new_y between -100000 and 100000) then raise exception 'Invalid position'; end if;
 insert into public.capture_item_layouts(project_id,capture_id,item_key,folder_id,x,y,version)
 values(c.project_id,c.id,target_key,target_folder,new_x,new_y,1)
 on conflict(capture_id,item_key) do update set folder_id=excluded.folder_id,x=excluded.x,y=excluded.y,version=capture_item_layouts.version+1 returning * into l;
 return l;
end $$;
revoke all on function public.move_capture_item(uuid,text,bigint,uuid,double precision,double precision) from public,anon;
grant execute on function public.move_capture_item(uuid,text,bigint,uuid,double precision,double precision) to authenticated;

