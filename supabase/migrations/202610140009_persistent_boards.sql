create table public.boards (
 id uuid primary key default gen_random_uuid(), project_id uuid not null unique references public.projects(id),
 active_phase text not null default 'assets' check(active_phase in ('assets','development','editing')),
 active_prompt jsonb, version bigint not null default 1, updated_at timestamptz not null default now(),
 unique(project_id,id)
);
create table public.board_items (
 project_id uuid not null, board_id uuid not null, id text not null check(length(id) between 1 and 256),
 kind text not null check(kind in ('prompt','asset')), asset_id uuid,
 payload jsonb not null check(jsonb_typeof(payload)='object'), sort_order integer not null default 0,
 version bigint not null default 1, deleted_at timestamptz,
 primary key(board_id,id), foreign key(project_id,board_id) references public.boards(project_id,id),
 foreign key(project_id,asset_id) references public.assets(project_id,id),
 check((kind='asset')=(asset_id is not null))
);
create table public.asset_annotations (
 id uuid primary key default gen_random_uuid(), project_id uuid not null, asset_id uuid not null,
 kind text not null check(kind in ('transcript','caption','text_revision')), revision integer not null,
 text_content text not null, origin text not null check(origin in ('ai','human','import')),
 created_by uuid references auth.users(id), created_at timestamptz not null default now(),
 foreign key(project_id,asset_id) references public.assets(project_id,id), unique(asset_id,kind,revision)
);
create table public.legacy_imports (
 project_id uuid not null references public.projects(id), batch_id uuid not null, legacy_id text not null,
 source_hash text not null, target_asset_id uuid, target_item_id text not null,
 status text not null check(status in ('ready','missing')), missing_reason text,
 primary key(project_id,batch_id,legacy_id), foreign key(project_id,target_asset_id) references public.assets(project_id,id)
);

create function public.initialize_project_board() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.boards(project_id) values(new.id) on conflict(project_id) do nothing;
 return new;
end $$;
create trigger initialize_board after insert on public.projects for each row execute function public.initialize_project_board();
insert into public.boards(project_id) select id from public.projects;
create function public.seed_phase_card() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.board_items(project_id,board_id,id,kind,payload)
 values(new.project_id,new.id,'phase-assets','prompt','{"id":"phase-assets","x":1025,"y":60,"image":"/fabula/ASSETS/ASSETS_legend.png","isDragging":false,"isPhaseCard":true,"baseSize":350}');
 return new;
end $$;
create trigger seed_board after insert on public.boards for each row execute function public.seed_phase_card();
insert into public.board_items(project_id,board_id,id,kind,payload)
 select project_id,id,'phase-assets','prompt','{"id":"phase-assets","x":1025,"y":60,"image":"/fabula/ASSETS/ASSETS_legend.png","isDragging":false,"isPhaseCard":true,"baseSize":350}'::jsonb from public.boards;

create function public.read_board(target_project uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.boards%rowtype; result jsonb;
begin
 if not public.is_project_member(target_project) then raise exception 'Project membership required' using errcode='42501'; end if;
 select * into b from public.boards where project_id=target_project;
 select jsonb_build_object('id',b.id,'version',b.version,'document',jsonb_build_object(
  'schemaVersion',1,'activePhase',b.active_phase,'activeCard',b.active_prompt,
  'placedCards',coalesce(jsonb_agg(i.payload order by i.sort_order,i.id) filter(where i.kind='prompt'),'[]'),
  'stickyNotes',coalesce(jsonb_agg(i.payload order by i.sort_order,i.id) filter(where i.kind='asset' and i.payload->>'view'<>'image'),'[]'),
  'imageStickers',coalesce(jsonb_agg(i.payload order by i.sort_order,i.id) filter(where i.kind='asset' and i.payload->>'view'='image'),'[]')))
 into result from public.board_items i where i.board_id=b.id and i.deleted_at is null;
 return result;
end $$;

create function public.publish_board_change(target_project uuid) returns void language plpgsql security definer set search_path='' as $$
declare seq bigint; b public.boards%rowtype;
begin
 update public.boards set version=version+1,updated_at=now() where project_id=target_project returning * into b;
 update public.projects set change_seq=change_seq+1 where id=target_project returning change_seq into seq;
 insert into public.project_events(project_id,seq,event_type,entity_type,entity_id,entity_version,actor_id)
 values(target_project,seq,'board.changed','board',b.id,b.version,auth.uid());
end $$;

create function public.place_ready_asset() returns trigger language plpgsql security definer set search_path='' as $$
declare b public.boards%rowtype; source_id uuid; parent public.board_items%rowtype; item jsonb; position bigint;
begin
 if new.state<>'ready' or new.deleted_at is not null or current_setting('fabula.board_write',true)='1' then return new; end if;
 if tg_op='UPDATE' and old.state='ready' then return new; end if;
 select * into b from public.boards where project_id=new.project_id for update;
 if b.id is null then return new; end if;
 if new.kind='text' and new.capture_context ? 'source_asset_id' then
  source_id := (new.capture_context->>'source_asset_id')::uuid;
  if not exists(select 1 from public.assets where id=source_id and project_id=new.project_id) then raise exception 'Invalid source asset'; end if;
  insert into public.asset_annotations(project_id,asset_id,kind,revision,text_content,origin,created_by)
  select new.project_id,source_id,'transcript',coalesce(max(revision),0)+1,new.original_text,
   case when new.capture_context->>'origin'='ai' then 'ai' else 'human' end,new.created_by
   from public.asset_annotations where asset_id=source_id and kind='transcript';
  -- A delayed AI result never replaces an already manually edited transcript.
  update public.board_items set payload=jsonb_set(payload,'{text}',to_jsonb(new.original_text)),version=version+1
   where board_id=b.id and asset_id=source_id and deleted_at is null
   and not exists(select 1 from public.asset_annotations where asset_id=source_id and origin='human' and created_at<new.created_at);
 else
  select * into parent from public.board_items where board_id=b.id and kind='prompt' and deleted_at is null
   and payload->>'image'=new.capture_context#>>'{card,image}' limit 1;
  select count(*) into position from public.board_items where board_id=b.id and kind='asset';
  item := jsonb_build_object('id','asset:'||new.id,'assetId',new.id,'x',coalesce((parent.payload->>'x')::numeric,120)+(position%4)*210,
   'y',coalesce((parent.payload->>'y')::numeric,240)+220+(position/4)*170,'view',case when new.kind='image' then 'image' else 'note' end);
  if parent.id is not null then item := item || jsonb_build_object('parentCardId',parent.id,'parentCardName',new.capture_context#>>'{card,name}'); end if;
  if new.kind='image' then item := item || jsonb_build_object('src','');
  else item := item || jsonb_build_object('text',coalesce(new.original_text,new.title,'Voice recording'),'isEditing',false,'noteType',case when new.kind='audio' then 'voice' else 'text' end,'voiceId',case when new.kind='audio' then new.id::text else null end); end if;
  insert into public.board_items(project_id,board_id,id,kind,asset_id,payload,sort_order)
   values(new.project_id,b.id,'asset:'||new.id,'asset',new.id,item,position::integer+1) on conflict(board_id,id) do nothing;
 end if;
 perform public.publish_board_change(new.project_id);
 return new;
end $$;
create trigger place_uploaded_asset after insert or update of state on public.assets for each row execute function public.place_ready_asset();

create function public.save_board(target_project uuid, expected_version bigint, command_id uuid, document jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.boards%rowtype; receipt public.command_receipts%rowtype; hash text;
 entry jsonb; entries jsonb; kind text; aid uuid; existing public.board_items%rowtype; item_id text; result jsonb; ordinal integer:=0;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then
  raise exception 'Editor permission required' using errcode='42501'; end if;
 select * into b from public.boards where project_id=target_project for update;
 hash := encode(extensions.digest(document::text || expected_version::text,'sha256'),'hex');
 select * into receipt from public.command_receipts r where r.project_id=target_project and r.actor_id=auth.uid() and r.command_id=save_board.command_id;
 if found then
  if receipt.request_hash<>hash or receipt.operation<>'save_board' then raise exception 'Command id reused with different content'; end if;
  return receipt.result;
 end if;
 if expected_version is null or expected_version<>b.version then raise exception 'BOARD_CONFLICT' using errcode='40001'; end if;
 if command_id is null or document->>'schemaVersion' is distinct from '1' or document->>'activePhase' not in ('assets','development','editing')
  or jsonb_typeof(document->'placedCards') is distinct from 'array' or jsonb_typeof(document->'stickyNotes') is distinct from 'array'
  or jsonb_typeof(document->'imageStickers') is distinct from 'array' or octet_length(document::text)>8000000 then raise exception 'Invalid board document'; end if;
 if document->'activeCard' is not null and document->'activeCard'<>'null'::jsonb and (jsonb_typeof(document->'activeCard')<>'object' or length(document#>>'{activeCard,name}')>512) then raise exception 'Invalid prompt'; end if;
 entries := (select coalesce(jsonb_agg(value || '{"view":"prompt"}'),'[]') from jsonb_array_elements(document->'placedCards'))
  || (select coalesce(jsonb_agg(value || '{"view":"note"}'),'[]') from jsonb_array_elements(document->'stickyNotes'))
  || (select coalesce(jsonb_agg(value || '{"view":"image"}'),'[]') from jsonb_array_elements(document->'imageStickers'));
 if jsonb_array_length(entries)>20000 or (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(entries)) then raise exception 'Duplicate or oversized board items'; end if;
 perform set_config('fabula.board_write','1',true);
 for entry in select value from jsonb_array_elements(entries) loop
  item_id := entry->>'id'; kind := case when entry->>'view'='prompt' then 'prompt' else 'asset' end;
  if item_id is null or jsonb_typeof(entry->'x') is distinct from 'number' or jsonb_typeof(entry->'y') is distinct from 'number'
    or abs((entry->>'x')::numeric)>10000000 or abs((entry->>'y')::numeric)>10000000 then raise exception 'Invalid board coordinates'; end if;
  select * into existing from public.board_items where board_id=b.id and id=item_id;
  if found and existing.deleted_at is not null then raise exception 'Deleted item cannot be resurrected'; end if;
  if kind='prompt' and (coalesce(entry->>'image','') not like '/fabula/%' or entry ? 'parentCardId') then raise exception 'Invalid prompt card'; end if;
  if entry->>'view'='note' and (jsonb_typeof(entry->'text') is distinct from 'string' or length(entry->>'text')>200000) then raise exception 'Invalid note'; end if;
  aid := nullif(entry->>'assetId','')::uuid;
  if kind='asset' then
   if existing.id is not null and existing.asset_id is distinct from aid then raise exception 'Cannot retarget an existing item'; end if;
   if aid is null then
    if entry->>'view' <> 'note' or entry->>'noteType'='voice' then raise exception 'Media must be saved as an asset first'; end if;
    aid := gen_random_uuid();
    insert into public.assets(id,project_id,kind,title,original_text,created_by,client_capture_id,state)
     values(aid,target_project,'text','Written memory',entry->>'text',auth.uid(),gen_random_uuid(),'ready');
   end if;
   if not exists(select 1 from public.assets where id=aid and project_id=target_project and deleted_at is null) then raise exception 'Invalid asset reference'; end if;
   entry := (entry - 'audioUrl' - 'src') || jsonb_build_object('assetId',aid);
   if entry->>'view'='image' then entry := entry || '{"src":""}'; end if;
   if entry->>'view'='note' and (existing.id is null or existing.payload->>'text' is distinct from entry->>'text') then
    insert into public.asset_annotations(project_id,asset_id,kind,revision,text_content,origin,created_by)
     select target_project,aid,'text_revision',coalesce(max(revision),0)+1,entry->>'text','human',auth.uid()
     from public.asset_annotations where asset_id=aid and kind='text_revision';
   end if;
  end if;
  entry := (entry - 'isDragging' - 'isEditing') || case when kind='prompt' then '{"isDragging":false}'::jsonb when entry->>'view'='note' then '{"isEditing":false}'::jsonb else '{}'::jsonb end;
  insert into public.board_items(project_id,board_id,id,kind,asset_id,payload,sort_order)
   values(target_project,b.id,item_id,kind,aid,entry,ordinal)
   on conflict(board_id,id) do update set payload=excluded.payload,sort_order=excluded.sort_order,version=board_items.version+1;
  ordinal:=ordinal+1;
 end loop;
 update public.board_items set deleted_at=now(),version=version+1 where board_id=b.id and deleted_at is null
  and id not in (select value->>'id' from jsonb_array_elements(entries));
 if exists(select 1 from public.board_items child where child.board_id=b.id and child.deleted_at is null and child.payload ? 'parentCardId'
  and not exists(select 1 from public.board_items parent where parent.board_id=b.id and parent.id=child.payload->>'parentCardId' and parent.kind='prompt' and parent.deleted_at is null)) then raise exception 'Invalid parent card'; end if;
 update public.boards set active_phase=document->>'activePhase',active_prompt=nullif(document->'activeCard','null') where id=b.id;
 perform public.publish_board_change(target_project);
 perform set_config('fabula.board_write','0',true);
 result := public.read_board(target_project);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq)
  values(target_project,auth.uid(),command_id,'save_board',hash,result,(select change_seq from public.projects where id=target_project));
 return result;
end $$;

alter table public.boards enable row level security;
alter table public.board_items enable row level security;
alter table public.asset_annotations enable row level security;
alter table public.legacy_imports enable row level security;
create policy "members read boards" on public.boards for select to authenticated using(public.is_project_member(project_id));
create policy "members read board items" on public.board_items for select to authenticated using(public.is_project_member(project_id));
create policy "members read annotations" on public.asset_annotations for select to authenticated using(public.is_project_member(project_id));
create policy "members read imports" on public.legacy_imports for select to authenticated using(public.is_project_member(project_id));
grant select on public.boards,public.board_items,public.asset_annotations,public.legacy_imports to authenticated;
revoke all on function public.read_board(uuid),public.save_board(uuid,bigint,uuid,jsonb),public.publish_board_change(uuid),public.place_ready_asset(),public.initialize_project_board(),public.seed_phase_card() from public,anon,authenticated;
grant execute on function public.read_board(uuid),public.save_board(uuid,bigint,uuid,jsonb) to authenticated;
-- Backfill existing ready media through the same placement function, preserving originals.
do $$ declare row record; begin
 for row in select id from public.assets where state='ready' and deleted_at is null order by created_at loop
  update public.assets set state='verifying' where id=row.id;
  update public.assets set state='ready' where id=row.id;
 end loop;
end $$;
