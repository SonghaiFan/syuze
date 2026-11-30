-- Additive boundary: capture_assets are user-facing multimodal Assets. Existing
-- assets remain immutable media/text records for the P1/P3 compatibility adapter.
create table public.folders (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
 stage text not null check(stage in ('assets','development','editing')),
 step_key text not null, title text not null, position integer not null,
 unique(project_id,id), unique(project_id,stage,step_key), unique(project_id,stage,position)
);
create table public.interview_prompts (
 id uuid primary key default gen_random_uuid(), project_id uuid not null, folder_id uuid not null unique,
 question text not null check(length(question) between 1 and 2000), source text not null check(source in ('ai','fallback')),
 created_at timestamptz not null default now(), unique(project_id,id),
 foreign key(project_id,folder_id) references public.folders(project_id,id)
);
create table public.interview_progress (
 project_id uuid not null references public.projects(id), user_id uuid not null references auth.users(id),
 folder_id uuid not null, updated_at timestamptz not null default now(), primary key(project_id,user_id),
 foreign key(project_id,folder_id) references public.folders(project_id,id)
);
create table public.capture_assets (
 id uuid primary key, project_id uuid not null references public.projects(id), created_by uuid not null references auth.users(id),
 prompt_id uuid, folder_id uuid, note text not null default '' check(length(note)<=200000),
 expected_media integer not null check(expected_media between 0 and 20),
 captured_at timestamptz not null, created_at timestamptz not null default now(),
 x double precision not null default -360, y double precision not null default 0,
 version bigint not null default 1,
 unique(project_id,id), foreign key(project_id,prompt_id) references public.interview_prompts(project_id,id),
 foreign key(project_id,folder_id) references public.folders(project_id,id),
 check(length(trim(note))>0 or expected_media>0)
);
create table public.capture_media (
 id uuid primary key, project_id uuid not null, capture_id uuid not null, asset_id uuid not null unique,
 position integer not null check(position>=0),
 foreign key(project_id,capture_id) references public.capture_assets(project_id,id),
 foreign key(project_id,asset_id) references public.assets(project_id,id), unique(capture_id,position)
);

create function public.ensure_interview_folders(target_project uuid) returns void language plpgsql security definer set search_path='' as $$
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
('editing','editing_climax','Climax',5),
('editing','editing_solution','Solution',6),
('editing','editing_epilogue','Epilogue',7),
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

create function public.save_interview_prompt(target_folder uuid, question_text text, question_source text)
returns public.interview_prompts language plpgsql security definer set search_path='' as $$
declare f public.folders%rowtype; p public.interview_prompts%rowtype;
begin
 select * into f from public.folders where id=target_folder and stage='assets';
 if f.id is null or not public.is_project_contributor(f.project_id) then raise exception 'Capture permission required' using errcode='42501'; end if;
 insert into public.interview_prompts(project_id,folder_id,question,source) values(f.project_id,f.id,question_text,question_source)
 on conflict(folder_id) do nothing;
 select * into p from public.interview_prompts where folder_id=f.id;
 return p;
end $$;

create function public.set_interview_step(target_folder uuid) returns void language plpgsql security definer set search_path='' as $$
declare f public.folders%rowtype; current_position integer;
begin
 select * into f from public.folders where id=target_folder and stage='assets';
 if f.id is null or not public.is_project_contributor(f.project_id) then raise exception 'Capture permission required' using errcode='42501'; end if;
 -- Serialize progress changes for this project/user; advance at most one step.
 perform pg_advisory_xact_lock(hashtextextended(f.project_id::text||auth.uid()::text,0));
 select q.position into current_position from public.interview_progress p join public.folders q on q.id=p.folder_id
 where p.project_id=f.project_id and p.user_id=auth.uid();
 if f.position>coalesce(current_position,0)+1 then raise exception 'Proceed in folder order'; end if;
 insert into public.interview_progress(project_id,user_id,folder_id) values(f.project_id,auth.uid(),f.id)
 on conflict(project_id,user_id) do update set folder_id=excluded.folder_id,updated_at=now();
end $$;

create function public.create_capture(target_project uuid, capture_id uuid, target_prompt uuid, content text, media_count integer, capture_time timestamptz)
returns public.capture_assets language plpgsql security definer set search_path='' as $$
declare p public.interview_prompts%rowtype; c public.capture_assets%rowtype;
begin
 if not public.is_project_contributor(target_project) then raise exception 'Capture permission required' using errcode='42501'; end if;
 select * into p from public.interview_prompts where id=target_prompt and project_id=target_project;
 if p.id is null then raise exception 'Interview question not found'; end if;
 insert into public.capture_assets(id,project_id,created_by,prompt_id,folder_id,note,expected_media,captured_at,y)
 values(capture_id,target_project,auth.uid(),p.id,p.folder_id,content,media_count,capture_time,
 (select count(*)*220 from public.capture_assets where project_id=target_project)) on conflict(id) do nothing;
 select * into c from public.capture_assets where id=capture_id;
 if c.project_id<>target_project or c.created_by<>auth.uid() or c.prompt_id<>target_prompt or c.note<>content or c.expected_media<>media_count or c.captured_at<>capture_time then
 raise exception 'Capture retry differs from saved content'; end if;
 return c;
end $$;

create function public.attach_capture_media(target_capture uuid, media_capture_id uuid, media_position integer)
returns void language plpgsql security definer set search_path='' as $$
declare c public.capture_assets%rowtype; a public.assets%rowtype;
begin
 select * into c from public.capture_assets where id=target_capture for update;
 if c.id is null or c.created_by<>auth.uid() or not public.is_project_contributor(c.project_id) then raise exception 'Capture permission required' using errcode='42501'; end if;
 select * into a from public.assets where project_id=c.project_id and client_capture_id=media_capture_id;
 if a.id is null or a.created_by<>auth.uid() or a.state<>'ready' or a.kind not in ('image','audio') or (a.capture_context->>'capture_id') is distinct from c.id::text or media_position>=c.expected_media then raise exception 'Invalid capture attachment'; end if;
 insert into public.capture_media(id,project_id,capture_id,asset_id,position) values(media_capture_id,c.project_id,c.id,a.id,media_position)
 on conflict(id) do nothing;
 if not exists(select 1 from public.capture_media where id=media_capture_id and capture_id=c.id and asset_id=a.id and position=media_position) then raise exception 'Attachment retry differs'; end if;
end $$;

create function public.move_capture(target_capture uuid, expected_version bigint, target_folder uuid, new_x double precision, new_y double precision)
returns public.capture_assets language plpgsql security definer set search_path='' as $$
declare c public.capture_assets%rowtype;
begin
 select * into c from public.capture_assets where id=target_capture for update;
 if c.id is null or not exists(select 1 from public.project_members where project_id=c.project_id and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501'; end if;
 if c.version<>expected_version then raise exception 'Layout changed on another device. Try again.' using errcode='40001'; end if;
 if target_folder is not null and not exists(select 1 from public.folders where id=target_folder and project_id=c.project_id and stage='assets') then raise exception 'Invalid folder'; end if;
 if new_x::text in ('NaN','Infinity','-Infinity') or new_y::text in ('NaN','Infinity','-Infinity') or abs(new_x)>100000 or abs(new_y)>100000 then raise exception 'Invalid position'; end if;
 update public.capture_assets set folder_id=target_folder,x=new_x,y=new_y,version=version+1 where id=c.id returning * into c;
 return c;
end $$;

-- RLS and grants: all mutations go through permission-checking commands.
do $$ declare t text; begin
 foreach t in array array['folders','interview_prompts','interview_progress','capture_assets','capture_media'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy member_read on public.%I for select to authenticated using(public.is_project_member(project_id)%s)',t,
 case when t='interview_progress' then ' and user_id=auth.uid()' else '' end);
 end loop;
end $$;
revoke all on function public.ensure_interview_folders(uuid), public.save_interview_prompt(uuid,text,text), public.set_interview_step(uuid), public.create_capture(uuid,uuid,uuid,text,integer,timestamptz), public.attach_capture_media(uuid,uuid,integer), public.move_capture(uuid,bigint,uuid,double precision,double precision) from public,anon;
grant execute on function public.ensure_interview_folders(uuid), public.save_interview_prompt(uuid,text,text), public.set_interview_step(uuid), public.create_capture(uuid,uuid,uuid,text,integer,timestamptz), public.attach_capture_media(uuid,uuid,integer), public.move_capture(uuid,bigint,uuid,double precision,double precision) to authenticated;

-- Original P1/P3 records stay readable/playable, but grouped attachments must
-- not become duplicate loose cards in the old board snapshot.
-- Keep the original trigger function for legacy uploads, with a WHEN guard.
drop trigger place_uploaded_asset on public.assets;
create trigger place_uploaded_asset after insert or update of state on public.assets for each row
 when (not (new.capture_context ? 'capture_id')) execute function public.place_ready_asset();
