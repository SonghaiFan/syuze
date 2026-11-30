-- Run against local Supabase only; every fixture is rolled back.
begin;
insert into auth.users(id, email) values
 ('10000000-0000-4000-8000-000000000001','p1-owner@example.invalid'),
 ('10000000-0000-4000-8000-000000000002','p1-other@example.invalid');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$
declare p uuid; a uuid; token text; seq bigint; key text;
begin
 select id into p from public.create_personal_project('P1 regression');
 if (select count(*) from public.create_personal_project('Retry')) <> 1 then raise exception 'Project retry failed'; end if;
 select id into a from public.create_asset(p,'audio','20000000-0000-4000-8000-000000000001','Test recording');
 key := p::text || '/' || a::text || '/original';
 if not public.can_upload_original(key) then raise exception 'Owner cannot upload'; end if;
 if public.can_upload_original(p::text || '/unknown/original') then raise exception 'Arbitrary storage path accepted'; end if;
 token := public.create_project_invite(p,'contributor');
 perform set_config('test.p',p::text,true);
 perform set_config('test.a',a::text,true);
 perform set_config('test.invite',token,true);
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.assets where id = a) then raise exception 'Cross-project asset visible'; end if;
 if exists(select 1 from public.projects where id = p) then raise exception 'Cross-project project visible'; end if;
 begin
   perform public.create_asset(p,'audio',gen_random_uuid(),'Denied');
   raise exception 'Unauthorized creation allowed';
 exception when insufficient_privilege then null; end;
 perform public.redeem_project_invite(token);
 perform public.redeem_project_invite(token);
 if not public.is_project_contributor(p) then raise exception 'Invitation failed'; end if;
 if public.can_upload_original(key) then raise exception 'Other contributor can overwrite recording'; end if;
 begin
   perform public.create_project_invite(p,'editor');
   raise exception 'Contributor issued invite';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 begin
   perform public.redeem_project_invite(token);
   raise exception 'Consumed invite accepted by another account';
 exception when raise_exception then
   if sqlerrm <> 'Invitation is invalid, expired or already used' then raise; end if;
 end;
 raise notice 'PASS: project isolation, invitation redemption/replay, capture ownership';
end $$;
reset role;
insert into storage.objects(bucket_id,name,metadata)
 values('fabula-assets',current_setting('test.p') || '/' || current_setting('test.a') || '/original',
 '{"size":1234,"mimetype":"audio/mp4"}');
set local role authenticated;
do $$
declare p uuid := current_setting('test.p')::uuid; a uuid := current_setting('test.a')::uuid;
 key text := p::text || '/' || a::text || '/original'; seq bigint;
begin
 perform public.complete_asset_upload(a,key,'audio/mp4;codecs=mp4a.40.2',1234);
 select change_seq into seq from public.projects where id=p;
 perform public.complete_asset_upload(a,key,'audio/mp4',1234);
 if (select change_seq from public.projects where id=p) <> seq then raise exception 'Duplicate event'; end if;
 if (select count(*) from public.asset_files where asset_id=a) <> 1 then raise exception 'Duplicate original'; end if;
 if public.can_upload_original(key) then raise exception 'Ready original still writable'; end if;
 begin
   perform public.complete_asset_upload(a,key,'audio/webm',1234);
   raise exception 'Wrong MIME accepted';
 exception when raise_exception then
   if sqlerrm <> 'Stored file type does not match upload receipt' then raise; end if;
 end;
 begin
   perform public.complete_asset_upload(a,key,'audio/mp4',1235);
   raise exception 'Wrong size accepted';
 exception when raise_exception then
   if sqlerrm <> 'Stored file size does not match upload receipt' then raise; end if;
 end;
 raise notice 'PASS: codec normalization, completion idempotency, size/type validation, immutable original';
end $$;
reset role;
-- Exercise worker recovery with a second original that has no client completion.
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('test.recovery', (select id::text from public.create_asset(current_setting('test.p')::uuid,'audio','20000000-0000-4000-8000-000000000002','Recovery')),true);
insert into storage.objects(bucket_id,name,metadata) values('fabula-assets',current_setting('test.p') || '/' || current_setting('test.recovery') || '/original','{"size":2000,"mimetype":"audio/webm"}');
update public.jobs set run_after='-infinity' where input_refs->>'asset_id'=current_setting('test.recovery');
set local role service_role;
do $$
declare job public.jobs%rowtype;
begin
 select * into job from public.claim_upload_job();
 if job.input_refs->>'asset_id' <> current_setting('test.recovery') then raise exception 'Wrong fixture claimed'; end if;
 begin
  perform public.finish_upload_job(job.id,gen_random_uuid());
  raise exception 'Stale lease accepted';
 exception when raise_exception then if sqlerrm <> 'Lease expired' then raise; end if; end;
 perform public.finish_upload_job(job.id,job.lease_token);
 if (select state from public.assets where id=current_setting('test.recovery')::uuid) <> 'ready' then raise exception 'Recovery failed'; end if;
 if (select status from public.jobs where id=job.id) <> 'succeeded' then raise exception 'Job not finished'; end if;
 raise notice 'PASS: worker recovers interrupted completion and rejects stale lease';
end $$;
rollback;
