alter table public.jobs add column queue_order bigint generated always as identity;

create or replace function public.request_transcription(target_asset uuid, request_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare a public.assets%rowtype; j public.jobs%rowtype; f uuid; existing_command public.command_receipts%rowtype; result_id uuid;
begin
 if not public.can_edit_transcript(target_asset) then raise exception 'Transcript permission required' using errcode='42501'; end if;
 select * into a from public.assets where id=target_asset;
 perform 1 from public.boards where project_id=a.project_id for update;
 select * into a from public.assets where id=target_asset for update;
 select * into existing_command from public.command_receipts where project_id=a.project_id and actor_id=auth.uid() and command_id=request_id;
 if found then
  if existing_command.operation<>'request_transcription' or existing_command.request_hash<>target_asset::text then raise exception 'Command id reused'; end if;
  return (existing_command.result->>'job_id')::uuid;
 end if;
 if request_id is null or a.kind<>'audio' or a.state<>'ready' or not exists(select 1 from public.projects where id=a.project_id and ai_enabled and status='active') then raise exception 'Enable project transcription first; a saved audio original is required'; end if;
 select id into f from public.asset_files where asset_id=a.id and variant='original' and state='verified';
 if f is null then raise exception 'Original unavailable'; end if;
 select * into j from public.jobs where project_id=a.project_id and type='transcribe' and input_refs->>'asset_id'=a.id::text order by queue_order desc limit 1 for update;
 if found and j.status in ('queued','running','failed','blocked') then
  if j.status in ('failed','blocked') then update public.jobs set status='queued',attempts=0,run_after=now(),error_code=null,error_summary=null,updated_at=now() where id=j.id; end if;
  result_id:=j.id;
 else
  insert into public.jobs(project_id,type,dedupe_key,input_refs,created_by)
  values(a.project_id,'transcribe','transcribe:'||a.id||':'||request_id,jsonb_build_object('asset_id',a.id,'file_id',f),auth.uid()) returning id into result_id;
 end if;
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq)
 values(a.project_id,auth.uid(),request_id,'request_transcription',target_asset::text,jsonb_build_object('job_id',result_id),(select change_seq from public.projects where id=a.project_id));
 return result_id;
end $$;

