create or replace function public.save_board(target_project uuid, expected_version bigint, command_id uuid, document jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.boards%rowtype; receipt public.command_receipts%rowtype; hash text;
 entry jsonb; entries jsonb; kind text; aid uuid; existing public.board_items%rowtype; item_id text; result jsonb; ordinal integer:=0; asset_kind text; annotation_kind text;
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
  if existing.id is not null and existing.kind<>kind then raise exception 'Cannot change item kind'; end if;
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
   select a.kind into asset_kind from public.assets a where a.id=aid and a.project_id=target_project and a.deleted_at is null;
   if not found then raise exception 'Invalid asset reference'; end if;
   if (entry->>'view'='image')<>(asset_kind='image') then raise exception 'Asset does not match item kind'; end if;
   annotation_kind:=case when asset_kind='audio' then 'transcript' when asset_kind='image' then 'caption' else 'text_revision' end;
   if entry->>'view'='note' then entry:=entry || jsonb_build_object('noteType',case when asset_kind='audio' then 'voice' else 'text' end); end if;
   entry := (entry - 'audioUrl' - 'src') || jsonb_build_object('assetId',aid);
   if entry->>'view'='image' then entry := entry || '{"src":""}'; end if;
   if entry->>'view'='note' and (existing.id is null or existing.payload->>'text' is distinct from entry->>'text') then
    insert into public.asset_annotations(project_id,asset_id,kind,revision,text_content,origin,created_by)
     select target_project,aid,annotation_kind,coalesce(max(revision),0)+1,entry->>'text',case when current_setting('fabula.import_mode',true)='1' then 'import' else 'human' end,auth.uid()
     from public.asset_annotations where asset_id=aid and asset_annotations.kind=annotation_kind;
   end if;
  end if;
  entry := (jsonb_strip_nulls(entry) - 'isDragging' - 'isEditing') || case when kind='prompt' then '{"isDragging":false}'::jsonb when entry->>'view'='note' then '{"isEditing":false}'::jsonb else '{}'::jsonb end;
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
