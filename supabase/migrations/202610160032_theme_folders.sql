-- Theme templates are reusable; folders are independently positioned instances.
create table public.folder_themes(key text primary key,title text not null,description text not null,position integer not null);
alter table public.folder_themes enable row level security;
create policy theme_read on public.folder_themes for select to authenticated using(true);
grant select on public.folder_themes to authenticated;
insert into public.folder_themes values
('hero','Hero','The person at the heart of the story: their background, values and changes over time.',0),
('allies','Allies','People who offered support, companionship or guidance, and the moments that shaped those relationships.',1),
('enemies','Enemies','Challenges, conflicts and difficult relationships: what happened and how the person responded.',2),
('space','Space','Places that hold memories: their atmosphere, daily life and why they matter.',3),
('magic_object','Magic Object','Meaningful objects, how they came into the person’s life and the memories they carry.',4),
('subplot','Subplot','A parallel thread such as a friendship, hobby or family event that adds another perspective to the main story.',5),
('narrator','Narrator','Whose perspective tells the story, what they witnessed and how they feel about it now.',6),
('moodboard','Moodboard','Sensory details: colors, sounds, textures and feelings that bring a memory to life.',7),
('form','Form','How the story could be shared: a letter, diary, conversation or scene, and who it is for.',8),
('concept_theme','Concept Theme','The ideas and life lessons connecting these memories, and what the person hopes to pass on.',9);
alter table public.folders add column theme_key text references public.folder_themes(key),add column description text not null default '',add column deleted_at timestamptz;
create or replace function public.ensure_interview_folders(target_project uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_project_member(target_project) then raise exception 'Project membership required' using errcode='42501'; end if;
 perform 1 from public.projects where id=target_project for update;
 if not exists(select 1 from public.folders where project_id=target_project and stage='assets') then
  insert into public.folders(project_id,stage,step_key,theme_key,title,description,position)
  select target_project,'assets',key,key,title,description,position from public.folder_themes;
 end if;
 insert into public.folders(project_id,stage,step_key,title,position)
 select target_project,v.* from (values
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

create function public.create_theme_folder(target_project uuid,folder_id uuid,theme text,new_x float8,new_y float8) returns public.folders language plpgsql security definer set search_path='' as $$
declare f public.folders;t public.folder_themes;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform 1 from public.projects where id=target_project for update;
 select * into t from public.folder_themes where key=theme;if not found then raise exception 'Unknown theme';end if;
 if folder_id is null or new_x is null or new_y is null or not(abs(new_x)<=100000 and abs(new_y)<=100000) then raise exception 'Invalid folder position';end if;
 select * into f from public.folders where id=folder_id;
 if found then
  if f.project_id<>target_project or f.theme_key<>theme or f.deleted_at is not null then raise exception 'Folder identity reused';end if;return f;
 end if;
 insert into public.folders(id,project_id,stage,step_key,theme_key,title,description,position,x,y)
 values(folder_id,target_project,'assets',folder_id::text,t.key,t.title,t.description,(select coalesce(max(position),-1)+1 from public.folders where project_id=target_project and stage='assets'),new_x,new_y) returning * into f;
 perform public.publish_board_change(target_project);return f;
end $$;
create function public.delete_theme_folder(target_folder uuid,expected_version bigint) returns void language plpgsql security definer set search_path='' as $$
declare f public.folders;
begin
 select * into f from public.folders where id=target_folder;
 if f.id is null or f.stage<>'assets' or not exists(select 1 from public.project_members where project_id=f.project_id and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform 1 from public.projects where id=f.project_id for update;
 select * into f from public.folders where id=target_folder for update;
 if f.deleted_at is not null then return;end if;
 if expected_version is distinct from f.version then raise exception 'Folder changed. Please retry.' using errcode='40001';end if;
 if exists(select 1 from public.capture_item_layouts where folder_id=f.id) or exists(
  select 1 from public.capture_assets c cross join lateral (
   select 'note' as key from public.note_assets where capture_id=c.id
   union select m.asset_id::text from public.capture_media m where m.capture_id=c.id
   union select a.id::text from public.assets a where a.project_id=c.project_id and a.capture_context->>'capture_id'=c.id::text
  ) i where c.folder_id=f.id and not exists(select 1 from public.capture_item_layouts l where l.capture_id=c.id and l.item_key=i.key)
 ) then raise exception 'Empty the folder before deleting it.';end if;
 update public.folders set deleted_at=now(),is_visible=false,version=version+1 where id=f.id;
 delete from public.interview_progress where folder_id=f.id;
 perform public.publish_board_change(f.project_id);
end $$;
revoke all on function public.create_theme_folder(uuid,uuid,text,float8,float8),public.delete_theme_folder(uuid,bigint) from public,anon;
grant execute on function public.create_theme_folder(uuid,uuid,text,float8,float8),public.delete_theme_folder(uuid,bigint) to authenticated;
-- Reject new filing into removed folders, including racing requests from another tab.
create function public.guard_active_folder() returns trigger language plpgsql set search_path='' as $$
declare removed timestamptz;
begin
 if tg_table_name='capture_assets' then
  if exists(select 1 from public.capture_assets where id=new.id) then return new;end if;
 end if;
 if new.folder_id is not null then
  select deleted_at into removed from public.folders where id=new.folder_id for share;
  if removed is not null then raise exception 'Folder was deleted. Choose another theme.';end if;
 end if;
 return new;
end $$;
create trigger active_capture_folder before insert on public.capture_assets for each row execute function public.guard_active_folder();
create trigger active_layout_folder before insert or update on public.capture_item_layouts for each row execute function public.guard_active_folder();
create or replace function public.set_interview_step(target_folder uuid) returns void language plpgsql security definer set search_path='' as $$
declare f public.folders%rowtype; current_position integer;
begin
 select * into f from public.folders where id=target_folder and stage='assets' and deleted_at is null;
 if f.id is null or not public.is_project_contributor(f.project_id) then raise exception 'Capture permission required' using errcode='42501'; end if;
 -- Serialize progress changes for this project/user; advance at most one step.
 perform pg_advisory_xact_lock(hashtextextended(f.project_id::text||auth.uid()::text,0));
 select q.position into current_position from public.interview_progress p join public.folders q on q.id=p.folder_id
 where p.project_id=f.project_id and p.user_id=auth.uid();
 if exists(select 1 from public.folders q where q.project_id=f.project_id and q.stage='assets' and q.deleted_at is null and q.position>coalesce(current_position,(select min(first.position) from public.folders first where first.project_id=f.project_id and first.stage='assets' and first.deleted_at is null)) and q.position<f.position) then raise exception 'Proceed in folder order';end if;
 insert into public.interview_progress(project_id,user_id,folder_id) values(f.project_id,auth.uid(),f.id)
 on conflict(project_id,user_id) do update set folder_id=excluded.folder_id,updated_at=now();
end $$;
