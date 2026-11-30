alter table public.jobs add constraint job_project_identity unique(project_id,id);
alter table public.ai_runs add constraint run_job_project_fk foreign key(project_id,job_id) references public.jobs(project_id,id);
alter table public.ai_runs add constraint run_asset_identity unique(project_id,asset_id,id);
alter table public.asset_annotations add constraint annotation_run_asset_fk foreign key(project_id,asset_id,ai_run_id) references public.ai_runs(project_id,asset_id,id);

create or replace function public.finish_transcription_job(job_id uuid, token uuid, transcript text, usage_data jsonb default '{}', elapsed_ms bigint default null)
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

