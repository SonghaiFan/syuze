-- Folder order drives interviews; canvas coordinates and visibility are separate.
alter table public.folders
 add column x double precision,
 add column y double precision,
 add column is_visible boolean not null default true,
 add column version bigint not null default 1 check(version>=1),
 add constraint folder_position_pair check((x is null)=(y is null)),
 add constraint folder_position_bounds check(x between -100000 and 100000 and y between -100000 and 100000);

create function public.update_folder_layout(target_folder uuid, expected_version bigint,
 new_x double precision default null, new_y double precision default null, show_on_board boolean default null)
returns public.folders language plpgsql security definer set search_path='' as $$
declare f public.folders%rowtype;
begin
 select * into f from public.folders where id=target_folder for update;
 if f.id is null or not exists(select 1 from public.project_members
  where project_id=f.project_id and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then
  raise exception 'Editor permission required' using errcode='42501';
 end if;
 if expected_version is null or f.version<>expected_version then
  raise exception 'Folder changed on another device. Try again.' using errcode='40001';
 end if;
 if (new_x is null)<>(new_y is null) then raise exception 'Provide both folder coordinates'; end if;
 if new_x is not null and (new_x::text in ('NaN','Infinity','-Infinity') or new_y::text in ('NaN','Infinity','-Infinity')
  or abs(new_x)>100000 or abs(new_y)>100000) then raise exception 'Invalid folder position'; end if;
 update public.folders set x=coalesce(new_x,x),y=coalesce(new_y,y),
 is_visible=coalesce(show_on_board,is_visible),version=version+1 where id=f.id returning * into f;
 return f;
end $$;
revoke all on function public.update_folder_layout(uuid,bigint,double precision,double precision,boolean) from public,anon;
grant execute on function public.update_folder_layout(uuid,bigint,double precision,double precision,boolean) to authenticated;
