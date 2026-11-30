alter table public.projects add column demo_layout_version integer not null default 1;
create function public.prepare_development_demo(target_project uuid) returns void language plpgsql security definer set search_path='' as $$
declare p public.projects; c uuid;
begin
 select * into p from public.projects where id=target_project for update;
 if p.created_by is distinct from auth.uid() or p.demo_mode is null then raise exception 'Own demo required' using errcode='42501';end if;
 if p.demo_layout_version>=2 then return;end if;
 perform public.ensure_development_table(target_project);
 select id into c from public.story_characters where project_id=target_project and position=0;
 perform public.rename_story_character(target_project,c,'陈远舟');
 perform public.add_story_character(target_project,'桂兰');
 perform public.add_story_character(target_project,'安安');
 with ordered as (select id,row_number() over(order by created_at,id)-1 as n from public.story_nodes where project_id=target_project and kind='fragment')
 update public.story_nodes s set folder_id=null,x=-750+(ordered.n%2)*320,y=180+(ordered.n/2)*440,version=version+1 from ordered where s.id=ordered.id;
 update public.projects set demo_layout_version=2 where id=target_project;
 perform public.publish_board_change(target_project);
end $$;
revoke all on function public.prepare_development_demo(uuid) from public,anon;
grant execute on function public.prepare_development_demo(uuid) to authenticated;
