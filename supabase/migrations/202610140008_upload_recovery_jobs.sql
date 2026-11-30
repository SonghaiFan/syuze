-- Recover a stored original if the phone disappears before completing the receipt.
create function public.queue_upload_verification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.kind in ('audio','image') then
  insert into public.jobs(project_id,type,dedupe_key,input_refs,created_by,run_after,max_attempts)
  values(new.project_id,'verify_upload','verify:' || new.id::text,jsonb_build_object('asset_id',new.id),new.created_by,now()+interval '30 seconds',20)
  on conflict (project_id,dedupe_key) do nothing;
 end if;
 return new;
end $$;
create trigger queue_asset_verification after insert on public.assets
 for each row execute function public.queue_upload_verification();

create function public.claim_upload_job()
returns setof public.jobs language plpgsql security definer set search_path = '' as $$
declare job public.jobs%rowtype;
begin
 select j.* into job from public.jobs j where j.type='verify_upload'
  and j.attempts < j.max_attempts and j.run_after <= now()
  and (j.status='queued' or (j.status='running' and j.lease_until < now()))
  order by j.run_after for update skip locked limit 1;
 if not found then return; end if;
 update public.jobs set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),
  lease_until=now()+interval '60 seconds',updated_at=now() where id=job.id returning * into job;
 return next job;
end $$;

create function public.finish_upload_job(job_id uuid, token uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare job public.jobs%rowtype; asset public.assets%rowtype; meta jsonb; key text;
 old_sub text := current_setting('request.jwt.claim.sub',true);
begin
 select j.* into job from public.jobs j where j.id=job_id and j.lease_token=token
  and j.status='running' and j.lease_until > now() for update;
 if not found then raise exception 'Lease expired'; end if;
 select a.* into asset from public.assets a where a.id=(job.input_refs->>'asset_id')::uuid;
 if not found or asset.deleted_at is not null then
  update public.jobs set status='cancelled',lease_token=null,lease_until=null where id=job.id;
  return;
 end if;
 if asset.state <> 'ready' then
  key := asset.project_id::text || '/' || asset.id::text || '/original';
  select o.metadata into meta from storage.objects o where o.bucket_id='fabula-assets' and o.name=key;
  if meta is null then
   update public.jobs set status=case when attempts>=max_attempts then 'failed' else 'queued' end,
    run_after=now()+interval '5 minutes',lease_token=null,lease_until=null,error_code='UPLOAD_NOT_PRESENT',updated_at=now()
    where id=job.id;
   return;
  end if;
  -- Use the capture owner's permissions; a revoked member must not publish data.
  perform set_config('request.jwt.claim.sub',asset.created_by::text,true);
  begin
   perform public.complete_asset_upload(asset.id,key,meta->>'mimetype',coalesce((meta->>'size')::bigint,(meta->>'contentLength')::bigint));
  exception when others then
   perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
   update public.jobs set status='blocked',error_code='VERIFICATION_FAILED',lease_token=null,lease_until=null,updated_at=now() where id=job.id;
   return;
  end;
  perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 end if;
 update public.jobs set status='succeeded',progress=100,lease_token=null,lease_until=null,error_code=null,updated_at=now() where id=job.id;
end $$;

-- Non-destructive cleanup: retain every original and all capture records.
create function public.cleanup_upload_jobs()
returns void language plpgsql security definer set search_path = '' as $$
begin
 update public.jobs set status='failed',lease_token=null,lease_until=null,error_code='LEASE_EXHAUSTED',updated_at=now()
 where type='verify_upload' and status='running' and lease_until<now() and attempts>=max_attempts;
 update public.project_invites set revoked_at=now() where expires_at<now() and redeemed_at is null and revoked_at is null;
end $$;
revoke all on function public.queue_upload_verification() from public,anon,authenticated;
revoke all on function public.claim_upload_job() from public,anon,authenticated;
revoke all on function public.finish_upload_job(uuid,uuid) from public,anon,authenticated;
revoke all on function public.cleanup_upload_jobs() from public,anon,authenticated;
grant execute on function public.claim_upload_job(),public.finish_upload_job(uuid,uuid),public.cleanup_upload_jobs() to service_role;

-- Existing pending uploads remain recoverable without opening the phone.
insert into public.jobs(project_id,type,dedupe_key,input_refs,created_by,run_after,max_attempts)
 select project_id,'verify_upload','verify:'||id::text,jsonb_build_object('asset_id',id),created_by,now(),20
 from public.assets where kind in ('audio','image') and state='uploading' and deleted_at is null
 on conflict(project_id,dedupe_key) do nothing;
