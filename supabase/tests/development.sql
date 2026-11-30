begin;
insert into auth.users(id,email) values('61000000-0000-4000-8000-000000000001','spatial-owner@example.invalid');
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000001',true);
do $$
declare p uuid; f uuid; f2 uuid; prompt public.interview_prompts; a public.capture_assets; b public.capture_assets; items jsonb; saved jsonb; cmd uuid:=gen_random_uuid(); frag uuid:=gen_random_uuid(); plot uuid:=gen_random_uuid(); n jsonb; sections jsonb; ch uuid:=gen_random_uuid(); demo uuid;
begin
 select id into p from public.create_personal_project('Spatial rollback'); perform public.ensure_interview_folders(p);
 if (select count(*) from public.folders where project_id=p and stage='editing')<>9 then raise exception 'Expected nine Reader steps';end if;
 select id into f from public.folders where project_id=p and stage='assets' and position=0;
 select id into f2 from public.folders where project_id=p and stage='assets' and position=1;
 prompt:=public.save_interview_prompt(f,'Question','fallback');
 a:=public.create_capture(p,gen_random_uuid(),prompt.id,'First original',0,now());b:=public.create_capture(p,gen_random_uuid(),prompt.id,'Second original',0,now());
 items:=jsonb_build_array(jsonb_build_object('captureId',a.id,'itemKey','note','version',0,'folderId',f,'x',0,'y',0,'parentStack','stack-test'),jsonb_build_object('captureId',b.id,'itemKey','note','version',0,'folderId',f,'x',0,'y',0,'parentStack','stack-test'));
 saved:=public.arrange_capture_items(p,cmd,items);
 if public.arrange_capture_items(p,cmd,items)<>saved then raise exception 'Arrangement retry changed result';end if;
 begin perform public.arrange_capture_items(p,gen_random_uuid(),items);raise exception 'Stale arrangement accepted';exception when serialization_failure then null;end;
 begin perform public.arrange_capture_items(p,gen_random_uuid(),jsonb_build_array((items->0)||jsonb_build_object('version',1,'x',100),(items->1)||jsonb_build_object('version',1,'folderId',f2)));raise exception 'Split stack accepted';exception when raise_exception then if sqlerrm<>'A stack must stay in one folder' then raise;end if;end;
 if (select x from public.capture_item_layouts where capture_id=a.id)<>0 then raise exception 'Atomic rollback failed';end if;

 perform public.ensure_development_table(p);
 perform public.ensure_development_table(p);
 perform public.add_story_character(p,'Second person');
 if (select count(*) from public.folders where project_id=p and stage='development')<>28 then raise exception 'Expected 2 by 14 table';end if;
 n:=public.ensure_stack_fragment(p,'stack-test','Memory','Demo document');
 if public.ensure_stack_fragment(p,'stack-test','Do not replace','Ignored')->>'id'<>n->>'id' then raise exception 'Duplicate Fragment';end if;
 if (select count(*) from public.story_nodes where project_id=p)<>1 then raise exception 'Duplicate node';end if;
 if (select jsonb_array_length(sources) from public.story_revisions where id=(n->>'adopted_revision_id')::uuid)<>2 then raise exception 'Missing source references';end if;
 if (n->>'folder_id') is not null or (n->>'x')::int>=0 then raise exception 'Fragment should begin outside table';end if;
 demo:=public.prepare_demo_project('example');
 perform public.prepare_development_demo(demo);perform public.prepare_development_demo(demo);
 if (select count(*) from public.story_characters where project_id=demo)<>3 then raise exception 'Demo rows not idempotent';end if;
 perform set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000099',true);
 begin perform public.add_story_character(p,'Intruder');raise exception 'Unauthorized character write';exception when insufficient_privilege then null;end;
 begin perform public.ensure_stack_fragment(p,'stack-test','Intruder','No');raise exception 'Unauthorized Fragment read';exception when insufficient_privilege then null;end;
end $$;
rollback;
