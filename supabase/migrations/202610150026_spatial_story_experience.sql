-- Native Spatial stack metadata belongs to each displayed original, not its upload envelope.
alter table public.capture_item_layouts add column parent_stack text,
 add column stack_restore jsonb, add column rotation double precision not null default 0,
 add column z_index double precision not null default 0;
create function public.arrange_capture_items(target_project uuid,command_id uuid,items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; l public.capture_item_layouts; receipt public.command_receipts; hash text; result jsonb:='[]';
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform 1 from public.projects where id=target_project for update;
 hash:=encode(extensions.digest(items::text,'sha256'),'hex');
 select * into receipt from public.command_receipts c where c.project_id=target_project and c.actor_id=auth.uid() and c.command_id=arrange_capture_items.command_id;
 if found then if receipt.operation<>'arrange_capture_items' or receipt.request_hash<>hash then raise exception 'Command id reused';end if;return receipt.result->'layouts';end if;
 if command_id is null or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>2000 then raise exception 'Invalid arrangement';end if;
 for item in select value from jsonb_array_elements(items) loop
  if not exists(select 1 from public.capture_assets where id=(item->>'captureId')::uuid and project_id=target_project) then raise exception 'Invalid project source';end if;
  if length(item->>'parentStack')>100 or abs(coalesce((item->>'rotation')::double precision,0))>360 or abs(coalesce((item->>'zIndex')::double precision,0))>1e16 then raise exception 'Invalid stack geometry';end if;
  if item->'stackRestore' is not null and item->'stackRestore'<>'null'::jsonb and not (jsonb_typeof(item->'stackRestore')='object' and abs((item->'stackRestore'->>'x')::numeric)<=100000 and abs((item->'stackRestore'->>'y')::numeric)<=100000 and abs((item->'stackRestore'->>'rotation')::numeric)<=360) then raise exception 'Invalid restore geometry';end if;
  l:=public.move_capture_item((item->>'captureId')::uuid,item->>'itemKey',(item->>'version')::bigint,(item->>'folderId')::uuid,(item->>'x')::double precision,(item->>'y')::double precision);
  update public.capture_item_layouts set parent_stack=item->>'parentStack',stack_restore=nullif(item->'stackRestore','null'::jsonb),rotation=coalesce((item->>'rotation')::double precision,0),z_index=coalesce((item->>'zIndex')::double precision,0)
   where capture_id=l.capture_id and item_key=l.item_key returning * into l;
  result:=result||to_jsonb(l);
 end loop;
 if exists(select 1 from public.capture_item_layouts where project_id=target_project and parent_stack is not null group by parent_stack having count(distinct coalesce(folder_id::text,'root'))>1) then raise exception 'A stack must stay in one folder';end if;
 perform public.publish_board_change(target_project);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq) values(target_project,auth.uid(),command_id,'arrange_capture_items',hash,jsonb_build_object('layouts',result),(select change_seq from public.projects where id=target_project));
 return result;
end $$;
revoke all on function public.arrange_capture_items(uuid,uuid,jsonb) from public,anon;
grant execute on function public.arrange_capture_items(uuid,uuid,jsonb) to authenticated;

alter table public.story_nodes add column origin_stack_id text;
create unique index one_fragment_per_stack on public.story_nodes(project_id,origin_stack_id) where origin_stack_id is not null;

create table public.editing_outlines (
 project_id uuid primary key references public.projects(id), version bigint not null default 1,
 sections jsonb not null default '[]' check(jsonb_typeof(sections)='array')
);
alter table public.editing_outlines enable row level security;
create policy member_read on public.editing_outlines for select to authenticated using(public.is_project_member(project_id));
grant select on public.editing_outlines to authenticated;
create function public.save_editing_outline(target_project uuid,expected_version bigint,command_id uuid,sections jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_version bigint; section jsonb; pid text; ids text[]:='{}'; chapter_ids text[]:='{}'; receipt public.command_receipts; hash text; result jsonb;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform 1 from public.projects where id=target_project for update;
 hash:=encode(extensions.digest(sections::text||expected_version::text,'sha256'),'hex');
 select * into receipt from public.command_receipts c where c.project_id=target_project and c.actor_id=auth.uid() and c.command_id=save_editing_outline.command_id;
 if found then if receipt.operation<>'save_editing_outline' or receipt.request_hash<>hash then raise exception 'Command id reused';end if;return receipt.result;end if;
 select version into current_version from public.editing_outlines where project_id=target_project;
 if expected_version is null or expected_version<>coalesce(current_version,0) then raise exception 'OUTLINE_CONFLICT: shared chapter order changed; local draft retained' using errcode='40001';end if;
 if command_id is null or jsonb_typeof(sections) is distinct from 'array' or jsonb_array_length(sections)>100 then raise exception 'Invalid chapters';end if;
 for section in select value from jsonb_array_elements(sections) loop
  if section->>'id' is null or section->>'id'=any(chapter_ids) or section->>'title' is null or length(trim(section->>'title')) not between 1 and 300 or jsonb_typeof(section->'plotIds') is distinct from 'array' then raise exception 'Invalid chapter boundary';end if;
  perform (section->>'id')::uuid;
  chapter_ids:=array_append(chapter_ids,section->>'id');
  if exists(select 1 from public.story_nodes where id=(section->>'id')::uuid and (project_id<>target_project or kind<>'chapter')) then raise exception 'Invalid chapter identity';end if;
  for pid in select jsonb_array_elements_text(section->'plotIds') loop
   if pid=any(ids) or not exists(select 1 from public.story_nodes where id=pid::uuid and project_id=target_project and kind='plot') then raise exception 'Invalid or duplicate plot';end if;
   ids:=array_append(ids,pid);
  end loop;
 end loop;
 insert into public.editing_outlines(project_id,version,sections) values(target_project,1,sections)
 on conflict(project_id) do update set version=editing_outlines.version+1,sections=excluded.sections;
 select to_jsonb(e) into result from public.editing_outlines e where project_id=target_project;
 perform public.publish_board_change(target_project);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq) values(target_project,auth.uid(),command_id,'save_editing_outline',hash,result,(select change_seq from public.projects where id=target_project));
 return result;
end $$;
revoke all on function public.save_editing_outline(uuid,bigint,uuid,jsonb) from public,anon;
grant execute on function public.save_editing_outline(uuid,bigint,uuid,jsonb) to authenticated;

-- Two independent, explicitly fictional demo workspaces; never reset personal work.
alter table public.projects add column demo_mode text check(demo_mode in ('start','example'));
drop index public.projects_one_active_owner_idx;
create unique index projects_one_active_owner_idx on public.projects(created_by) where status='active' and demo_mode is null;
create unique index projects_demo_mode_idx on public.projects(created_by,demo_mode) where status='active' and demo_mode is not null;
create function public.prepare_demo_project(mode text) returns uuid language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501';end if;
 if mode is null or mode not in ('start','example') then raise exception 'Invalid demo mode';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 select id into p from public.projects where created_by=auth.uid() and demo_mode=mode and status='active';
 if p is null then
  insert into public.projects(title,created_by,ai_enabled,demo_mode) values('那只掉漆的小蓝船 · '||case mode when 'start' then '开始整理' else '完成示例' end,auth.uid(),false,mode) returning id into p;
  insert into public.project_members(project_id,user_id,role) values(p,auth.uid(),'owner');
 end if;
 return p;
end $$;
revoke all on function public.prepare_demo_project(text) from public,anon;
grant execute on function public.prepare_demo_project(text) to authenticated;

-- Add the missing Reader's Step without overwriting existing layouts or membership.
update public.folders set position=position+100 where stage='editing' and position>=5;
update public.folders set position=position-99 where stage='editing' and position>=105;
insert into public.folders(project_id,stage,step_key,title,position)
 select distinct project_id,'editing','editing_crisis','Crisis',5 from public.folders where stage='editing' on conflict do nothing;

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

create or replace function public.ensure_interview_folders(target_project uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_project_member(target_project) then raise exception 'Project membership required' using errcode='42501'; end if;
 insert into public.folders(project_id,stage,step_key,title,position)
 select target_project,v.* from (values
('assets','hero','Hero',0),
('assets','allies','Allies',1),
('assets','enemies','Enemies',2),
('assets','magic_object','Magic Object',3),
('assets','space','Space',4),
('assets','subplot1','Subplot 1',5),
('assets','subplot2','Subplot 2',6),
('assets','narrator','Narrator',7),
('assets','moodboard','Moodboard',8),
('assets','form','Form',9),
('assets','concept_theme','Concept Theme',10),
('editing','editing_prologue','Prologue',0),
('editing','editing_setup','Set Up',1),
('editing','editing_catalyst','Catalyst',2),
('editing','editing_rising','Rising Action',3),
('editing','editing_midpoint','Mid Point',4),
('editing','editing_crisis','Crisis',5),
('editing','editing_climax','Climax',6),
('editing','editing_solution','Solution',7),
('editing','editing_epilogue','Epilogue',8),
('development','dev_ordinary','Ordinary World',0),
('development','dev_call','Call to Action',1),
('development','dev_anxiety','Anxiety of the Call',2),
('development','dev_mentor','Mentor''s Aid',3),
('development','dev_threshold','Through the Threshold',4),
('development','dev_newworld','New World',5),
('development','dev_trials','Trials',6),
('development','dev_fulfillment','Fulfillment',7),
('development','dev_nightfall','Nightfall',8),
('development','dev_central','Central Trial',9),
('development','dev_outcome','Outcome',10),
('development','dev_relapse','Relapse',11),
('development','dev_resurrection','Resurrection',12),
('development','dev_conclusion','Conclusion',13) ) as v(stage,step_key,title,position) on conflict(project_id,stage,step_key) do nothing;
end $$;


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
  where p.created_by = caller_id and p.status = 'active' and p.demo_mode is null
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

