begin;
insert into auth.users(id,email) values('64000000-0000-4000-8000-000000000001','themes@example.invalid');
select set_config('request.jwt.claim.sub','64000000-0000-4000-8000-000000000001',true);
do $$
declare p uuid; a public.folders; b public.folders; c public.capture_assets; prompt public.interview_prompts; n integer;
begin
 select id into p from public.create_personal_project('Theme rollback');
 perform public.ensure_interview_folders(p);
 if (select count(*) from public.folders where project_id=p and stage='assets')<>10 then raise exception 'Expected ten themes';end if;
 a:=public.create_theme_folder(p,gen_random_uuid(),'subplot',20,30);
 b:=public.create_theme_folder(p,gen_random_uuid(),'subplot',40,50);
 if a.id=b.id or a.description='' or a.theme_key<>b.theme_key then raise exception 'Template not reusable';end if;
 prompt:=public.save_interview_prompt(a.id,'Side story?','fallback');
 c:=public.create_capture(p,gen_random_uuid(),prompt.id,'Kept note',0,now());
 begin
  perform public.delete_theme_folder(a.id,a.version);raise exception 'Nonempty folder deleted';
 exception when raise_exception then if sqlerrm<>'Empty the folder before deleting it.' then raise;end if;end;
 perform public.arrange_capture_items(p,gen_random_uuid(),jsonb_build_array(jsonb_build_object('captureId',c.id,'itemKey','note','version',0,'folderId',null,'x',100,'y',120,'parentStack','kept-stack')));
 perform public.delete_theme_folder(a.id,a.version);
 perform public.ensure_interview_folders(p);
 if not exists(select 1 from public.folders where id=a.id and deleted_at is not null) then raise exception 'Folder restored by refresh';end if;
 if not exists(select 1 from public.capture_item_layouts where capture_id=c.id and folder_id is null and parent_stack='kept-stack') then raise exception 'Assets not retained';end if;
 begin
  perform public.move_capture_item(c.id,'note',1,a.id,0,0);raise exception 'Filed into deleted folder';
 exception when raise_exception then if sqlerrm<>'Folder was deleted. Choose another theme.' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin
  perform public.delete_theme_folder(b.id,b.version);raise exception 'Unauthorized delete';
 exception when insufficient_privilege then null;end;
end $$;
rollback;
