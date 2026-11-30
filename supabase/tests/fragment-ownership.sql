begin;
insert into auth.users(id,email) values('62000000-0000-4000-8000-000000000001','ownership@example.invalid');
select set_config('request.jwt.claim.sub','62000000-0000-4000-8000-000000000001',true);
do $$
declare p uuid; f uuid; prompt public.interview_prompts; a public.capture_assets; b public.capture_assets; n jsonb; items jsonb; sources jsonb; count_before integer;
begin
 select id into p from public.create_personal_project('Ownership rollback');
 perform public.ensure_development_table(p);
 select id into f from public.folders where project_id=p and stage='assets' and position=0;
 prompt:=public.save_interview_prompt(f,'Question','fallback');
 a:=public.create_capture(p,gen_random_uuid(),prompt.id,'First',0,now());
 b:=public.create_capture(p,gen_random_uuid(),prompt.id,'Second',0,now());
 items:=jsonb_build_array(jsonb_build_object('captureId',a.id,'itemKey','note','version',0,'folderId',null,'x',0,'y',0,'parentStack','root-stack'),jsonb_build_object('captureId',b.id,'itemKey','note','version',0,'folderId',null,'x',0,'y',0,'parentStack','root-stack'));
 perform public.arrange_capture_items(p,gen_random_uuid(),items);
 begin
  perform public.ensure_stack_fragment(p,'root-stack','No','No');
  raise exception 'Root stack accepted';
 exception when raise_exception then if sqlerrm<>'File an unassigned stack in an Assets folder first' then raise;end if;end;
 items:=jsonb_build_array((items->0)||jsonb_build_object('version',1,'folderId',f),(items->1)||jsonb_build_object('version',1,'folderId',f));
 perform public.arrange_capture_items(p,gen_random_uuid(),items);
 n:=public.ensure_stack_fragment(p,'root-stack','Filed','Text');
 if (select count(*) from public.fragment_assets where project_id=p)<>2 then raise exception 'Missing claims';end if;
 if public.ensure_stack_fragment(p,'root-stack','Retry','Ignored')->>'id'<>n->>'id' then raise exception 'Retry identity changed';end if;
 items:=jsonb_build_array((items->0)||jsonb_build_object('version',2,'parentStack','renamed'),(items->1)||jsonb_build_object('version',2,'parentStack','renamed'));
 perform public.arrange_capture_items(p,gen_random_uuid(),items);
 begin
  perform public.ensure_stack_fragment(p,'renamed','Duplicate','No');raise exception 'Duplicate owner accepted';
 exception when raise_exception then if sqlerrm<>'Asset already belongs to a Fragment' then raise;end if;end;
 select r.sources into sources from public.story_revisions r where r.id=(n->>'adopted_revision_id')::uuid;
 -- An owner's own candidate is allowed and does not release claims from history.
 perform public.write_story(p,gen_random_uuid(),jsonb_build_object('op','revise','id',n->>'id','version',n->'version','title','Same owner','body','Revised','source','human','sources',sources));
 if (select count(*) from public.fragment_assets where project_id=p)<>2 then raise exception 'Candidate changed ownership';end if;
 if (select count(*) from public.story_nodes where project_id=p)<>1 then raise exception 'Rejected write left a node';end if;
end $$;
rollback;
