begin;
insert into auth.users(id,email) values('63000000-0000-4000-8000-000000000001','notes@example.invalid');
select set_config('request.jwt.claim.sub','63000000-0000-4000-8000-000000000001',true);
do $$
declare p uuid; f uuid; prompt public.interview_prompts; a public.capture_assets; cid uuid:=gen_random_uuid(); cmd uuid:=gen_random_uuid(); note jsonb; result jsonb; fragment jsonb; snap jsonb;
begin
 select id into p from public.create_personal_project('Notes rollback');
 perform public.ensure_development_table(p);
 select id into f from public.folders where project_id=p and stage='assets' and position=0;
 prompt:=public.save_interview_prompt(f,'Question','fallback');
 a:=public.create_capture(p,gen_random_uuid(),prompt.id,'Phone original',0,now());
 if not exists(select 1 from public.note_assets where capture_id=a.id and body='Phone original') then raise exception 'Phone note missing';end if;
 note:=jsonb_build_object('captureId',cid,'version',0,'title','Desktop','body','','presentation',jsonb_build_object('width',240,'height',190),'folderId',f,'x',0,'y',0,'parentStack','mixed-notes');
 result:=public.save_note_assets(p,cmd,jsonb_build_array(note));
 if public.save_note_assets(p,cmd,jsonb_build_array(note))<>result then raise exception 'Receipt changed';end if;
 if not exists(select 1 from public.capture_item_layouts where capture_id=cid and item_key='note') then raise exception 'Empty desktop note missing layout';end if;
 note:=note||jsonb_build_object('version',1,'body','Desktop edited');
 perform public.save_note_assets(p,gen_random_uuid(),jsonb_build_array(note));
 begin
  perform public.save_note_assets(p,gen_random_uuid(),jsonb_build_array(note));raise exception 'Stale version accepted';
 exception when serialization_failure then null;end;
 perform public.save_note_assets(p,gen_random_uuid(),jsonb_build_array(note||jsonb_build_object('captureId',a.id,'version',1,'body','Phone edited')));
 if (select note_assets.body from public.note_assets where capture_id=a.id)<>'Phone edited' then raise exception 'Phone edit missing';end if;
 -- Retrying the original phone upload still matches its immutable envelope.
 perform public.create_capture(p,a.id,prompt.id,'Phone original',0,a.captured_at);
 perform public.arrange_capture_items(p,gen_random_uuid(),jsonb_build_array(jsonb_build_object('captureId',a.id,'itemKey','note','version',0,'folderId',f,'x',30,'y',0,'parentStack','mixed-notes')));
 fragment:=public.ensure_stack_fragment(p,'mixed-notes','Mixed notes','Summary');
 select sources into snap from public.story_revisions where id=(fragment->>'adopted_revision_id')::uuid;
 if not exists(select 1 from jsonb_array_elements(snap) s where s->>'note'='Phone edited') or not exists(select 1 from jsonb_array_elements(snap) s where s->>'note'='Desktop edited') then raise exception 'Fragment did not snapshot edited notes';end if;
 perform public.save_note_assets(p,gen_random_uuid(),jsonb_build_array(note||jsonb_build_object('version',2,'body','Later edit')));
 if (select sources from public.story_revisions where id=(fragment->>'adopted_revision_id')::uuid)<>snap then raise exception 'Snapshot changed';end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin
  perform public.save_note_assets(p,gen_random_uuid(),jsonb_build_array(note));raise exception 'Unauthorized edit accepted';
 exception when insufficient_privilege then null;end;
end $$;
rollback;
