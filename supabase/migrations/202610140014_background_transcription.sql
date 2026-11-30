-- Background transcription references immutable originals; annotations are append-only.
alter table public.asset_annotations add constraint annotation_identity unique(project_id,asset_id,id);
alter table public.assets add column current_transcript_id uuid;
alter table public.assets add column transcript_version bigint not null default 0;
alter table public.assets add constraint asset_transcript_fk foreign key(project_id,id,current_transcript_id)
 references public.asset_annotations(project_id,asset_id,id);
create table public.ai_runs (
 id uuid primary key default gen_random_uuid(), project_id uuid not null, job_id uuid not null references public.jobs(id),
 asset_id uuid not null, file_id uuid not null, attempt_no integer not null, lease_token uuid not null unique,
 provider text not null check(provider='openrouter'), model text not null, prompt_version text not null default 'stt-v1',
 input_snapshot jsonb not null, input_hash text not null, baseline_version bigint not null,
 status text not null check(status in ('running','succeeded','failed','abandoned')),
 output jsonb, usage jsonb, duration_ms bigint, error_code text, created_at timestamptz not null default now(), finished_at timestamptz,
 foreign key(project_id,asset_id,file_id) references public.asset_files(project_id,asset_id,id),
 unique(job_id,attempt_no), unique(project_id,id)
);
alter table public.asset_annotations add column ai_run_id uuid;
alter table public.asset_annotations add constraint annotation_run_fk foreign key(project_id,ai_run_id) references public.ai_runs(project_id,id);
create unique index annotation_one_run on public.asset_annotations(ai_run_id) where ai_run_id is not null;
alter table public.ai_runs enable row level security;
create policy "members read ai runs" on public.ai_runs for select to authenticated using(public.is_project_member(project_id));
grant select on public.ai_runs to authenticated;

-- Preserve adopted P2 revisions. Do not queue historical recordings automatically.
update public.assets a set current_transcript_id=(select n.id from public.asset_annotations n where n.asset_id=a.id and n.kind='transcript' order by n.revision desc limit 1),
 transcript_version=case when exists(select 1 from public.asset_annotations n where n.asset_id=a.id and n.kind='transcript') then 1 else 0 end where a.kind='audio';

create function public.can_edit_transcript(target_asset uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.assets a join public.project_members m on m.project_id=a.project_id
 where a.id=target_asset and a.deleted_at is null and m.user_id=auth.uid() and m.revoked_at is null
 and (m.role in ('owner','editor') or (m.role='contributor' and a.created_by=auth.uid())));
$$;

create function public.adopt_transcript_revision(target_asset uuid, annotation_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.assets%rowtype; n public.asset_annotations%rowtype;
begin
 select * into a from public.assets where id=target_asset;
 perform 1 from public.boards where project_id=a.project_id for update;
 select * into a from public.assets where id=target_asset for update;
 select * into n from public.asset_annotations where id=annotation_id and asset_id=a.id and project_id=a.project_id and kind='transcript';
 if not found or a.kind<>'audio' then raise exception 'Invalid transcript revision'; end if;
 if a.current_transcript_id=annotation_id then return; end if;
 update public.assets set current_transcript_id=annotation_id,transcript_version=transcript_version+1,version=version+1,updated_at=now() where id=a.id;
 update public.board_items set payload=jsonb_set(payload,'{text}',to_jsonb(n.text_content)),version=version+1
 where project_id=a.project_id and asset_id=a.id and deleted_at is null;
 if current_setting('fabula.board_write',true) is distinct from '1' then perform public.publish_board_change(a.project_id); end if;
end $$;

create function public.adopt_human_transcript() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='transcript' and new.origin in ('human','import') then perform public.adopt_transcript_revision(new.asset_id,new.id); end if;
 return new;
end $$;
create trigger adopt_manual_annotation after insert on public.asset_annotations for each row execute function public.adopt_human_transcript();

create function public.queue_audio_transcription() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='audio' and new.state='ready' and new.deleted_at is null and (tg_op='INSERT' or old.state is distinct from 'ready')
 and not (new.capture_context ? 'import_batch') and exists(select 1 from public.projects where id=new.project_id and ai_enabled and status='active') then
  insert into public.jobs(project_id,type,dedupe_key,input_refs,created_by)
   select new.project_id,'transcribe','transcribe:'||new.id,jsonb_build_object('asset_id',new.id,'file_id',f.id),new.created_by
   from public.asset_files f where f.asset_id=new.id and f.variant='original' and f.state='verified'
   on conflict(project_id,dedupe_key) do nothing;
 end if;
 return new;
end $$;
create trigger queue_ready_audio after insert or update of state on public.assets for each row execute function public.queue_audio_transcription();

create function public.publish_job_change() returns trigger language plpgsql security definer set search_path='' as $$
declare seq bigint;
begin
 if new.type<>'transcribe' then return new; end if;
 if tg_op='UPDATE' and new.status=old.status and new.attempts=old.attempts then return new; end if;
 update public.projects set change_seq=change_seq+1 where id=new.project_id returning change_seq into seq;
 insert into public.project_events(project_id,seq,event_type,entity_type,entity_id,payload)
 values(new.project_id,seq,'transcription.'||new.status,'job',new.id,jsonb_build_object('asset_id',new.input_refs->>'asset_id','status',new.status));
 return new;
end $$;
create trigger transcription_status_changed after insert or update on public.jobs for each row execute function public.publish_job_change();

create function public.set_project_ai_enabled(target_project uuid, enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.project_members where project_id=target_project and user_id=auth.uid() and role='owner' and revoked_at is null) then
 raise exception 'Owner permission required' using errcode='42501'; end if;
 update public.projects set ai_enabled=enabled,version=version+1 where id=target_project;
 -- Disabling fences in-flight attempts; originals and existing revisions remain readable.
 if not enabled then
  update public.ai_runs set status='abandoned',finished_at=now(),error_code='AI_DISABLED' where project_id=target_project and status='running';
  update public.jobs set status='blocked',lease_token=null,lease_until=null,error_code='AI_DISABLED' where project_id=target_project and type='transcribe' and status in ('running','queued');
 end if;
end $$;

create function public.claim_transcription_job(provider_model text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs%rowtype; a public.assets%rowtype; f public.asset_files%rowtype; run_id uuid; snapshot jsonb;
begin
 -- Exhausted leases terminate rather than remaining running forever.
 update public.ai_runs r set status='abandoned',finished_at=now(),error_code='LEASE_EXPIRED'
 from public.jobs j where r.job_id=j.id and r.status='running' and j.status='running' and j.lease_until<now();
 update public.jobs set status='failed',error_code='LEASE_EXHAUSTED',lease_token=null,lease_until=null
 where type='transcribe' and status='running' and lease_until<now() and attempts>=max_attempts;
 select jobs.* into j from public.jobs jobs join public.projects p on p.id=jobs.project_id
 where jobs.type='transcribe' and jobs.attempts<jobs.max_attempts and jobs.run_after<=now() and p.ai_enabled and p.status='active'
 and (jobs.status='queued' or (jobs.status='running' and jobs.lease_until<now())) order by jobs.run_after
 for update of jobs skip locked limit 1;
 if not found then return null; end if;
 select * into a from public.assets where id=(j.input_refs->>'asset_id')::uuid and project_id=j.project_id;
 select * into f from public.asset_files where id=(j.input_refs->>'file_id')::uuid and asset_id=a.id and project_id=j.project_id and variant='original';
 if a.id is null or a.deleted_at is not null or a.state<>'ready' or a.kind<>'audio' or f.id is null or f.state<>'verified' then
  update public.jobs set status='cancelled',error_code='SOURCE_UNAVAILABLE',lease_token=null,lease_until=null where id=j.id;
  return null;
 end if;
 if provider_model is null or length(provider_model)>200 then raise exception 'Invalid model'; end if;
 update public.jobs set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds',error_code=null,error_summary=null,updated_at=now()
 where id=j.id returning * into j;
 snapshot:=jsonb_build_object('schemaVersion',1,'asset_id',a.id,'file_id',f.id,'object_key',f.object_key,'bucket',f.bucket,
 'mime_type',f.mime_type,'byte_size',f.byte_size,'sha256',f.sha256,'transcript_id',a.current_transcript_id,'transcript_version',a.transcript_version);
 insert into public.ai_runs(project_id,job_id,asset_id,file_id,attempt_no,lease_token,provider,model,input_snapshot,input_hash,baseline_version,status)
 select j.project_id,j.id,a.id,f.id,coalesce(max(attempt_no),0)+1,j.lease_token,'openrouter',provider_model,snapshot,
 encode(extensions.digest(snapshot::text,'sha256'),'hex'),a.transcript_version,'running' from public.ai_runs where job_id=j.id returning id into run_id;
 return jsonb_build_object('id',j.id,'token',j.lease_token,'run_id',run_id,'input',snapshot,'model',provider_model);
end $$;

create function public.heartbeat_transcription_job(job_id uuid, token uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.jobs j set lease_until=now()+interval '90 seconds' where j.id=job_id and j.lease_token=token and j.status='running' and j.lease_until>now()
 and exists(select 1 from public.projects p where p.id=j.project_id and p.ai_enabled and p.status='active');
 return found;
end $$;

create function public.finish_transcription_job(job_id uuid, token uuid, transcript text, usage_data jsonb default '{}', elapsed_ms bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs%rowtype; r public.ai_runs%rowtype; a public.assets%rowtype; n uuid; adopted boolean:=false; result jsonb;
begin
 select * into r from public.ai_runs where ai_runs.job_id=finish_transcription_job.job_id and lease_token=token;
 if r.status='succeeded' then return r.output; end if;
 perform 1 from public.boards where project_id=r.project_id for update;
 select * into j from public.jobs where id=job_id and lease_token=token and status='running' and lease_until>now() for update;
 if not found or r.status<>'running' then raise exception 'Lease expired' using errcode='40001'; end if;
 perform 1 from public.boards where project_id=j.project_id for update;
 select * into a from public.assets where id=r.asset_id for update;
 if a.deleted_at is not null or a.state<>'ready' or not exists(select 1 from public.projects where id=j.project_id and ai_enabled and status='active') then
  raise exception 'Source unavailable' using errcode='40001'; end if;
 if transcript is null or length(trim(transcript))=0 or length(transcript)>200000 then raise exception 'Invalid transcript'; end if;
 insert into public.asset_annotations(project_id,asset_id,kind,revision,text_content,origin,ai_run_id)
 select j.project_id,a.id,'transcript',coalesce(max(revision),0)+1,trim(transcript),'ai',r.id from public.asset_annotations where asset_id=a.id and kind='transcript' returning id into n;
 -- First AI revision may display automatically; subsequent results require explicit adoption.
 if a.current_transcript_id is null and a.transcript_version=r.baseline_version then
  perform public.adopt_transcript_revision(a.id,n); adopted:=true;
 end if;
 result:=jsonb_build_object('annotation_id',n,'adopted',adopted);
 update public.ai_runs set status='succeeded',output=result,usage=usage_data,duration_ms=elapsed_ms,finished_at=now() where id=r.id;
 update public.jobs set status='succeeded',output_refs=result,progress=100,lease_token=null,lease_until=null,error_code=null,updated_at=now() where id=j.id;
 return result;
end $$;

create function public.fail_transcription_job(job_id uuid, token uuid, failure_code text, retryable boolean, retry_seconds integer default 0)
returns void language plpgsql security definer set search_path='' as $$
declare j public.jobs%rowtype;
begin
 select * into j from public.jobs where id=job_id and lease_token=token and status='running' and lease_until>now() for update;
 if not found then raise exception 'Lease expired' using errcode='40001'; end if;
 update public.ai_runs set status='failed',error_code=left(failure_code,80),finished_at=now() where ai_runs.job_id=j.id and lease_token=token;
 update public.jobs set status=case when not retryable then 'blocked' when attempts>=max_attempts then 'failed' else 'queued' end,
 error_code=left(failure_code,80),error_summary=null,run_after=now()+make_interval(secs=>least(3600,greatest(retry_seconds,(15*power(2,least(attempts-1,8)))::integer))),
 lease_token=null,lease_until=null,updated_at=now() where id=j.id;
end $$;

create function public.request_transcription(target_asset uuid, request_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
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
 select * into j from public.jobs where project_id=a.project_id and type='transcribe' and input_refs->>'asset_id'=a.id::text order by created_at desc limit 1 for update;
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

create function public.revise_transcript(target_asset uuid, expected_version bigint, content text, command_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.assets%rowtype; n uuid; receipt public.command_receipts%rowtype; hash text; result jsonb;
begin
 if not public.can_edit_transcript(target_asset) then raise exception 'Transcript permission required' using errcode='42501'; end if;
 select * into a from public.assets where id=target_asset;
 perform 1 from public.boards where project_id=a.project_id for update;
 select * into a from public.assets where id=target_asset for update;
 hash:=encode(extensions.digest(target_asset::text||expected_version::text||content,'sha256'),'hex');
 select * into receipt from public.command_receipts r where r.project_id=a.project_id and r.actor_id=auth.uid() and r.command_id=revise_transcript.command_id;
 if found then
  if receipt.operation<>'revise_transcript' or receipt.request_hash<>hash then raise exception 'Command id reused'; end if;
  return receipt.result;
 end if;
 if a.kind<>'audio' or expected_version is null or a.transcript_version<>expected_version then raise exception 'TRANSCRIPT_CONFLICT' using errcode='40001'; end if;
 if command_id is null or content is null or length(trim(content))=0 or length(content)>200000 then raise exception 'Invalid transcript'; end if;
 insert into public.asset_annotations(project_id,asset_id,kind,revision,text_content,origin,created_by)
 select a.project_id,a.id,'transcript',coalesce(max(revision),0)+1,trim(content),'human',auth.uid() from public.asset_annotations where asset_id=a.id and kind='transcript' returning id into n;
 result:=jsonb_build_object('annotation_id',n,'version',a.transcript_version+1);
 insert into public.command_receipts(project_id,actor_id,command_id,operation,request_hash,result,project_seq)
 values(a.project_id,auth.uid(),command_id,'revise_transcript',hash,result,(select change_seq from public.projects where id=a.project_id));
 return result;
end $$;

create function public.accept_transcript(target_asset uuid, annotation_id uuid, expected_version bigint) returns void language plpgsql security definer set search_path='' as $$
declare a public.assets%rowtype;
begin
 if not public.can_edit_transcript(target_asset) then raise exception 'Transcript permission required' using errcode='42501'; end if;
 select * into a from public.assets where id=target_asset;
 perform 1 from public.boards where project_id=a.project_id for update;
 select * into a from public.assets where id=target_asset for update;
 if a.current_transcript_id=annotation_id then return; end if;
 if expected_version is null or a.transcript_version<>expected_version then raise exception 'TRANSCRIPT_CONFLICT' using errcode='40001'; end if;
 perform public.adopt_transcript_revision(a.id,annotation_id);
end $$;

revoke all on function public.can_edit_transcript(uuid),public.adopt_transcript_revision(uuid,uuid),public.adopt_human_transcript(),public.queue_audio_transcription(),public.publish_job_change() from public,anon,authenticated;
revoke all on function public.claim_transcription_job(text),public.heartbeat_transcription_job(uuid,uuid),public.finish_transcription_job(uuid,uuid,text,jsonb,bigint),public.fail_transcription_job(uuid,uuid,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.claim_transcription_job(text),public.heartbeat_transcription_job(uuid,uuid),public.finish_transcription_job(uuid,uuid,text,jsonb,bigint),public.fail_transcription_job(uuid,uuid,text,boolean,integer) to service_role;
revoke all on function public.set_project_ai_enabled(uuid,boolean),public.request_transcription(uuid,uuid),public.revise_transcript(uuid,bigint,text,uuid),public.accept_transcript(uuid,uuid,bigint) from public,anon;
grant execute on function public.set_project_ai_enabled(uuid,boolean),public.request_transcription(uuid,uuid),public.revise_transcript(uuid,bigint,text,uuid),public.accept_transcript(uuid,uuid,bigint) to authenticated;
