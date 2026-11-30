-- No legacy importer, prompt-card seeding, or automatic sticker materialization.
drop trigger if exists seed_board on public.boards;
drop trigger if exists place_asset_on_board on public.assets;
-- Trigger name is looked up rather than depending on an old migration spelling.
do $$ declare t text; begin
 for t in select tgname from pg_trigger where tgfoid='public.place_ready_asset()'::regprocedure loop
  execute format('drop trigger %I on public.assets',t);
 end loop;
end $$;
drop function public.import_board(uuid,bigint,uuid,uuid,text,jsonb,jsonb);
drop function public.mark_import_missing(uuid);
drop function public.save_board(uuid,bigint,uuid,jsonb);
drop function public.read_board(uuid);
drop function public.place_ready_asset();
drop function public.seed_phase_card();
drop table public.legacy_imports;
drop table public.board_items;

-- Later-stage transcript adoption updates the revision reference, never raw items.
create or replace function public.adopt_transcript_revision(target_asset uuid,annotation_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.assets%rowtype; n public.asset_annotations%rowtype;
begin
 select * into a from public.assets where id=target_asset;
 perform 1 from public.boards where project_id=a.project_id for update;
 select * into a from public.assets where id=target_asset for update;
 select * into n from public.asset_annotations where id=annotation_id and asset_id=a.id and project_id=a.project_id and kind='transcript';
 if not found or a.kind<>'audio' then raise exception 'Invalid transcript revision';end if;
 if a.current_transcript_id=annotation_id then return;end if;
 update public.assets set current_transcript_id=annotation_id,transcript_version=transcript_version+1,version=version+1,updated_at=now() where id=a.id;
 perform public.publish_board_change(a.project_id);
end $$;
