begin;
insert into auth.users(id,email) values('60000000-0000-4000-8000-000000000001','story-owner@example.invalid'),('60000000-0000-4000-8000-000000000002','story-other@example.invalid');
select set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',true);
do $$
declare p uuid; foreign_project uuid; f uuid; ef uuid; prompt public.interview_prompts; c public.capture_assets; c2 public.capture_assets; frag uuid:=gen_random_uuid(); plot uuid:=gen_random_uuid(); chapter uuid:=gen_random_uuid(); memoir uuid:=gen_random_uuid(); result jsonb; payload jsonb; command uuid:=gen_random_uuid(); adopted uuid; candidate uuid;
begin
 select id into p from public.create_personal_project('Story rollback checks');
 perform public.ensure_interview_folders(p);
 select id into f from public.folders where project_id=p and stage='development' and position=0;
 select id into ef from public.folders where project_id=p and stage='editing' and position=0;
 prompt:=public.save_interview_prompt((select id from public.folders where project_id=p and stage='assets' and position=0),'Demo question','fallback');
 c:=public.create_capture(p,gen_random_uuid(),prompt.id,'DEMO story original note',0,now());
 c2:=public.create_capture(p,gen_random_uuid(),prompt.id,'Second original',0,now());
 perform public.arrange_capture_items(p,gen_random_uuid(),jsonb_build_array(
 jsonb_build_object('captureId',c.id,'itemKey','note','version',0,'folderId',c.folder_id,'x',0,'y',0,'parentStack','story-stack'),
 jsonb_build_object('captureId',c2.id,'itemKey','note','version',0,'folderId',c2.folder_id,'x',0,'y',0,'parentStack','story-stack')));
 payload:=jsonb_build_object('op','create','id',frag,'kind','fragment','stackId','story-stack','title','First fragment','body','Demo summary','source','demo','sources',jsonb_build_array(jsonb_build_object('id',c.id,'itemKeys',jsonb_build_array('note')),jsonb_build_object('id',c2.id,'itemKeys',jsonb_build_array('note'))));
 result:=public.write_story(p,command,payload); adopted:=(result->>'adopted_revision_id')::uuid;
 if public.write_story(p,command,payload)<>result then raise exception 'Retry was not idempotent'; end if;
 begin perform public.write_story(p,command,payload||'{"title":"Changed"}');raise exception 'Reused command accepted';exception when raise_exception then if sqlerrm<>'Command id reused' then raise;end if;end;
 result:=public.write_story(p,gen_random_uuid(),jsonb_build_object('op','move','id',frag,'version',2,'folderId',f,'x',24,'y',30));
 begin perform public.write_story(p,gen_random_uuid(),jsonb_build_object('op','move','id',frag,'version',2,'x',0,'y',0));raise exception 'Stale version accepted';exception when serialization_failure then null;end;
 begin perform public.write_story(p,gen_random_uuid(),jsonb_build_object('op','move','id',frag,'version',3,'folderId',ef,'x',0,'y',0));raise exception 'Wrong folder accepted';exception when raise_exception then if sqlerrm<>'Invalid stage folder' then raise;end if;end;
 result:=public.write_story(p,gen_random_uuid(),jsonb_build_object('op','create','id',plot,'kind','plot','title','First plot','body','Plot demo','source','demo','originFolderId',f,'sources',jsonb_build_array(jsonb_build_object('id',frag,'revisionId',adopted))));
 result:=public.write_story(p,gen_random_uuid(),jsonb_build_object('op','create','id',chapter,'kind','chapter','title','First chapter','body','Chapter demo','source','demo','sources',jsonb_build_array(jsonb_build_object('id',plot,'revisionId',result->>'adopted_revision_id'))));
 result:=public.write_story(p,gen_random_uuid(),jsonb_build_object('op','create','id',memoir,'kind','memoir','title','Memoir','body','Memoir demo','source','demo','sources',jsonb_build_array(jsonb_build_object('id',chapter,'revisionId',result->>'adopted_revision_id'))));
 result:=public.write_story(p,gen_random_uuid(),payload||jsonb_build_object('op','revise','version',3,'source','human','body','Human correction'));
 if (result->>'adopted_revision_id')::uuid<>adopted then raise exception 'Candidate replaced adopted summary';end if;
 select id into candidate from public.story_revisions where node_id=frag and id<>adopted;
 perform public.write_story(p,gen_random_uuid(),jsonb_build_object('op','adopt','id',frag,'version',4,'revisionId',candidate));
 if not exists(select 1 from public.story_revisions where node_id=plot and sources->0->>'revisionId'=adopted::text) then raise exception 'Downstream snapshot changed';end if;
 if (select count(*) from public.story_nodes where project_id=p)<>4 then raise exception 'Incorrect narrative chain';end if;
 perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000002',true);
 begin perform public.write_story(p,gen_random_uuid(),payload);raise exception 'Foreign project mutation accepted';exception when insufficient_privilege then null;end;
end $$;
set local role authenticated;
do $$ begin
 if exists(select 1 from public.story_nodes where title='First fragment') then raise exception 'RLS exposed narrative';end if;
 if exists(select 1 from public.story_revisions where body='Demo summary') then raise exception 'RLS exposed revision';end if;
 if has_function_privilege('anon','public.write_story(uuid,uuid,jsonb)','execute') then raise exception 'Anonymous mutation allowed';end if;
end $$;
reset role;
rollback;
