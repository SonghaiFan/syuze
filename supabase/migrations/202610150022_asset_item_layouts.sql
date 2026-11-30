-- A capture is an upload envelope. Its individual originals have separate layout.
create table public.capture_item_layouts (
 project_id uuid not null,
 capture_id uuid not null,
 item_key text not null,
 folder_id uuid,
 x double precision not null,
 y double precision not null,
 version bigint not null default 1,
 primary key(capture_id,item_key),
 foreign key(project_id,capture_id) references public.capture_assets(project_id,id),
 foreign key(project_id,folder_id) references public.folders(project_id,id),
 check (version > 0),
 check (x between -100000 and 100000 and y between -100000 and 100000)
);
alter table public.capture_item_layouts enable row level security;
create policy member_read on public.capture_item_layouts for select to authenticated using(public.is_project_member(project_id));
grant select on public.capture_item_layouts to authenticated;
create function public.move_capture_item(target_capture uuid,target_key text,expected_version bigint,target_folder uuid,new_x double precision,new_y double precision)
returns public.capture_item_layouts language plpgsql security definer set search_path='' as $$
declare c public.capture_assets%rowtype; l public.capture_item_layouts%rowtype;
begin
 -- Serialize even first moves, before a layout row exists.
 select * into c from public.capture_assets where id=target_capture for update;
 if c.id is null or not exists(select 1 from public.project_members where project_id=c.project_id and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501'; end if;
 if target_key is null or not ((target_key='note' and length(trim(c.note))>0) or exists(select 1 from public.assets a where a.project_id=c.project_id and a.id::text=target_key and (a.capture_context->>'capture_id'=c.id::text or exists(select 1 from public.capture_media m where m.capture_id=c.id and m.asset_id=a.id)))) then raise exception 'Invalid asset item'; end if;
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

-- Assets are raw source material. Transcription is an explicit later-stage action.
-- Existing jobs and human/AI revisions remain intact; request_transcription remains available.
create or replace function public.queue_audio_transcription() returns trigger language plpgsql security definer set search_path='' as $$
begin return new; end $$;
