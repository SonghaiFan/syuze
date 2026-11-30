-- Asset identity is (capture_id, item_key), not the multi-item capture envelope.
-- Historical revisions reserve their originals too; adoption cannot steal attachments.
create table public.fragment_assets (
 project_id uuid not null references public.projects(id),
 capture_id uuid not null references public.capture_assets(id),
 item_key text not null,
 fragment_id uuid not null references public.story_nodes(id),
 primary key(project_id,capture_id,item_key)
);
alter table public.fragment_assets enable row level security;
create policy member_read on public.fragment_assets for select to authenticated using(public.is_project_member(project_id));
grant select on public.fragment_assets to authenticated;

create function public.fragment_source_items(sources jsonb) returns table(capture_id uuid,item_key text)
language sql stable set search_path='' as $$
 select (s->>'id')::uuid,k from jsonb_array_elements(sources) s
 cross join lateral jsonb_array_elements_text(case when jsonb_typeof(s->'itemKeys')='array' then s->'itemKeys' else
   (case when length(trim(coalesce(s->>'note','')))>0 then '["note"]'::jsonb else '[]'::jsonb end) ||
   coalesce((select jsonb_agg(m->>'asset_id') from jsonb_array_elements(coalesce(s->'media','[]'::jsonb)) m),'[]'::jsonb)
 end) k;
$$;
revoke all on function public.fragment_source_items(jsonb) from public,anon,authenticated;

create function public.guard_fragment_creation() returns trigger language plpgsql security definer set search_path='' as $$
declare total integer; folders integer; filed integer;
begin
 if new.kind<>'fragment' then return new;end if;
 perform 1 from public.projects where id=new.project_id for update;
 select count(*),count(distinct l.folder_id),count(f.id) into total,folders,filed
 from public.capture_item_layouts l left join public.folders f on f.id=l.folder_id and f.project_id=new.project_id and f.stage='assets'
 where l.project_id=new.project_id and l.parent_stack=new.origin_stack_id;
 if new.origin_stack_id is null or total<2 or folders<>1 or filed<>total then
  raise exception 'File an unassigned stack in an Assets folder first';
 end if;
 if exists(select 1 from public.capture_item_layouts l join public.fragment_assets a
  on a.project_id=l.project_id and a.capture_id=l.capture_id and a.item_key=l.item_key
  where l.project_id=new.project_id and l.parent_stack=new.origin_stack_id) then
  raise exception 'Asset already belongs to a Fragment';
 end if;
 return new;
end $$;
create trigger guard_fragment_creation before insert on public.story_nodes for each row execute function public.guard_fragment_creation();

create function public.claim_fragment_assets() returns trigger language plpgsql security definer set search_path='' as $$
declare item record;
begin
 if not exists(select 1 from public.story_nodes where id=new.node_id and kind='fragment') then return new;end if;
 perform 1 from public.projects where id=new.project_id for update;
 for item in select * from public.fragment_source_items(new.sources) loop
  if exists(select 1 from public.fragment_assets a where a.project_id=new.project_id and a.capture_id=item.capture_id and a.item_key=item.item_key and a.fragment_id<>new.node_id) then
   raise exception 'Asset already belongs to a Fragment';
  end if;
  insert into public.fragment_assets(project_id,capture_id,item_key,fragment_id)
   values(new.project_id,item.capture_id,item.item_key,new.node_id) on conflict do nothing;
 end loop;
 return new;
end $$;
create trigger claim_fragment_assets after insert on public.story_revisions for each row execute function public.claim_fragment_assets();
revoke all on function public.guard_fragment_creation(),public.claim_fragment_assets() from public,anon,authenticated;
