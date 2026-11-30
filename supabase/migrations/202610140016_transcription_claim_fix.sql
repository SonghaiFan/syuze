create or replace function public.claim_transcription_job(provider_model text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs%rowtype; a public.assets%rowtype; f public.asset_files%rowtype; run_id uuid; snapshot jsonb;
begin
 -- Exhausted leases terminate rather than remaining running forever.
 update public.ai_runs r set status='abandoned',finished_at=now(),error_code='LEASE_EXPIRED'
 from public.jobs expired_task where r.job_id=expired_task.id and r.status='running' and expired_task.status='running' and expired_task.lease_until<now();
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

