create function public.mark_import_missing(target_asset uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.assets set state='missing' where id=target_asset and created_by=auth.uid() and state='uploading'
  and exists(select 1 from public.project_members m where m.project_id=assets.project_id and m.user_id=auth.uid() and m.revoked_at is null and m.role in ('owner','editor'));
 update public.jobs set status='cancelled' where input_refs->>'asset_id'=target_asset::text and created_by=auth.uid();
end $$;
create function public.import_board(target_project uuid, expected_version bigint, command_id uuid, batch_id uuid, source_hash text, document jsonb, mappings jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; entry jsonb;
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and revoked_at is null and role in ('owner','editor')) then raise exception 'Editor permission required' using errcode='42501'; end if;
 perform 1 from public.boards where project_id=target_project for update;
 if exists(select 1 from public.legacy_imports l where l.project_id=target_project and l.batch_id=import_board.batch_id) then
  if exists(select 1 from public.legacy_imports l where l.project_id=target_project and l.batch_id=import_board.batch_id and l.source_hash<>import_board.source_hash) then raise exception 'Import batch changed'; end if;
  return public.read_board(target_project);
 end if;
 result:=public.save_board(target_project,expected_version,command_id,document);
 for entry in select value from jsonb_array_elements(mappings) loop
  if not exists(select 1 from public.board_items where project_id=target_project and id=entry->>'itemId' and deleted_at is null) then raise exception 'Imported item not present'; end if;
  insert into public.legacy_imports(project_id,batch_id,legacy_id,source_hash,target_asset_id,target_item_id,status,missing_reason)
   values(target_project,batch_id,entry->>'legacyId',source_hash,nullif(entry->>'assetId','')::uuid,entry->>'itemId',entry->>'status',entry->>'reason');
 end loop;
 return result;
end $$;
revoke all on function public.mark_import_missing(uuid),public.import_board(uuid,bigint,uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.mark_import_missing(uuid),public.import_board(uuid,bigint,uuid,uuid,text,jsonb,jsonb) to authenticated;
