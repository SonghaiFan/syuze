-- Development is a character by Hero's Step table. Each cell remains a folder.
create table public.story_characters (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
 name text not null check(length(trim(name)) between 1 and 100), position integer not null check(position>=0),
 unique(project_id,position),unique(project_id,id)
);
alter table public.story_characters enable row level security;
create policy member_read on public.story_characters for select to authenticated using(public.is_project_member(project_id));
grant select on public.story_characters to authenticated;
alter table public.folders add column character_id uuid, add column hero_step text;
alter table public.folders add foreign key(project_id,character_id) references public.story_characters(project_id,id);
create unique index development_cell_identity on public.folders(project_id,character_id,hero_step) where stage='development';
create function public.ensure_development_table(target_project uuid) returns void language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
 if not public.is_project_member(target_project) then raise exception 'Project access required' using errcode='42501';end if;
 perform 1 from public.projects where id=target_project for update;
 perform public.ensure_interview_folders(target_project);
 insert into public.story_characters(project_id,name,position) values(target_project,'Hero #1',0) on conflict(project_id,position) do nothing;
 select id into c from public.story_characters where project_id=target_project and position=0;
 update public.folders set character_id=c,hero_step=step_key where project_id=target_project and stage='development' and character_id is null;
end $$;
create function public.add_story_character(target_project uuid,character_name text) returns uuid language plpgsql security definer set search_path='' as $$
declare c uuid; pos integer;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform public.ensure_development_table(target_project);
 select coalesce(max(position),-1)+1 into pos from public.story_characters where project_id=target_project;
 if pos>=12 then raise exception 'Maximum 12 characters';end if;
 insert into public.story_characters(project_id,name,position) values(target_project,trim(character_name),pos) returning id into c;
 insert into public.folders(project_id,stage,step_key,title,position,character_id,hero_step)
 select target_project,'development',f.hero_step||':'||c::text,f.title,pos*14+f.position,c,f.hero_step from public.folders f join public.story_characters sc on sc.id=f.character_id where f.project_id=target_project and f.stage='development' and sc.position=0;
 perform public.publish_board_change(target_project);return c;
end $$;
create function public.rename_story_character(target_project uuid,target_character uuid,character_name text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 update public.story_characters set name=trim(character_name) where project_id=target_project and id=target_character;
 if not found then raise exception 'Character not found';end if;
 perform public.publish_board_change(target_project);
end $$;
revoke all on function public.ensure_development_table(uuid),public.add_story_character(uuid,text),public.rename_story_character(uuid,uuid,text) from public,anon;
grant execute on function public.ensure_development_table(uuid),public.add_story_character(uuid,text),public.rename_story_character(uuid,uuid,text) to authenticated;
-- Entering Development materializes each captured stack exactly once, even across tabs.
create function public.ensure_stack_fragment(target_project uuid,stack_id text,document_title text,document_body text) returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.story_nodes; sources jsonb; idx integer; result jsonb;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501';end if;
 perform 1 from public.projects where id=target_project for update;
 select * into n from public.story_nodes where project_id=target_project and origin_stack_id=stack_id;
 if found then return to_jsonb(n);end if;
 if (select count(*) from public.capture_item_layouts where project_id=target_project and parent_stack=stack_id)<2 then raise exception 'Group at least two originals';end if;
 select jsonb_agg(jsonb_build_object('id',capture_id,'itemKeys',keys)) into sources from (select capture_id,jsonb_agg(item_key order by item_key) keys from public.capture_item_layouts where project_id=target_project and parent_stack=stack_id group by capture_id) q;
 select count(*) into idx from public.story_nodes where project_id=target_project and kind='fragment';
 result:=public.write_story(target_project,gen_random_uuid(),jsonb_build_object('op','create','id',gen_random_uuid(),'kind','fragment','stackId',stack_id,'title',document_title,'body',document_body,'sources',sources,'source','demo'));
 update public.story_nodes set x=-750+(idx%2)*320,y=180+(idx/2)*440 where id=(result->>'id')::uuid returning * into n;
 return to_jsonb(n);
end $$;
revoke all on function public.ensure_stack_fragment(uuid,text,text,text) from public,anon;
grant execute on function public.ensure_stack_fragment(uuid,text,text,text) to authenticated;
