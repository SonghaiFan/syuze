create or replace function public.place_ready_asset() returns trigger language plpgsql security definer set search_path='' as $$
declare b public.boards%rowtype; source_id uuid; parent public.board_items%rowtype; item jsonb; position bigint;
begin
 if new.state<>'ready' or new.deleted_at is not null or current_setting('fabula.board_write',true)='1' then return new; end if;
 if tg_op='UPDATE' and old.state='ready' then return new; end if;
 select * into b from public.boards where project_id=new.project_id for update;
 if b.id is null then return new; end if;
 if new.kind='text' and new.capture_context ? 'source_asset_id' then
  source_id := (new.capture_context->>'source_asset_id')::uuid;
  if not public.can_edit_transcript(source_id) then raise exception 'Transcript permission required' using errcode='42501'; end if;
  -- Browser text is human authored. AI output only enters via a leased worker task.
  if new.capture_context->>'origin'='ai' then raise exception 'Use background transcription for AI revisions'; end if;
  insert into public.asset_annotations(project_id,asset_id,kind,revision,text_content,origin,created_by)
  select new.project_id,source_id,'transcript',coalesce(max(revision),0)+1,new.original_text,'human',new.created_by
  from public.asset_annotations where asset_id=source_id and kind='transcript';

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
