-- Original media is append-only. A dropped response can be retried without
-- allowing a contributor to replace another recording (or their own original).
create or replace function public.can_upload_original(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assets a where
      object_name = a.project_id::text || '/' || a.id::text || '/original'
      and a.created_by = auth.uid() and a.state = 'uploading'
      and a.deleted_at is null and public.is_project_contributor(a.project_id)
  );
$$;
revoke all on function public.can_upload_original(text) from public, anon;
grant execute on function public.can_upload_original(text) to authenticated;
drop policy "contributors upload media" on storage.objects;
drop policy "contributors replace media" on storage.objects;
drop policy "editors delete media" on storage.objects;
create policy "capture owner uploads original" on storage.objects for insert to authenticated
  with check (bucket_id = 'fabula-assets' and public.can_upload_original(name));

create or replace function public.create_project_invite(target_project uuid, invite_role text default 'contributor')
returns text language plpgsql security definer set search_path = '' as $$
declare token text;
begin
  if not exists(select 1 from public.project_members m where m.project_id = target_project
    and m.user_id = auth.uid() and m.role = 'owner' and m.revoked_at is null) then
    raise exception 'Project owner permission required' using errcode = '42501';
  end if;
  if invite_role is null or invite_role not in ('editor', 'contributor', 'viewer') then
    raise exception 'Invalid invitation role';
  end if;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.project_invites(project_id, token_hash, role, created_by, expires_at)
  values(target_project, encode(extensions.digest(token, 'sha256'), 'hex'), invite_role, auth.uid(), now() + interval '7 days');
  return token;
end;
$$;

create or replace function public.redeem_project_invite(invite_token text)
returns table(id uuid, title text) language plpgsql security definer set search_path = '' as $$
declare invitation public.project_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if invite_token is null or length(invite_token) <> 64 then raise exception 'Invalid invitation'; end if;
  select i.* into invitation from public.project_invites i
    where i.token_hash = encode(extensions.digest(invite_token, 'sha256'), 'hex') for update;
  if not found or invitation.revoked_at is not null or invitation.expires_at <= now()
    or (invitation.redeemed_by is not null and invitation.redeemed_by <> auth.uid()) then
    raise exception 'Invitation is invalid, expired or already used';
  end if;
  if not exists(select 1 from public.projects p where p.id = invitation.project_id and p.status = 'active') then
    raise exception 'Project unavailable';
  end if;
  if invitation.redeemed_by is null then
    insert into public.project_members(project_id, user_id, role)
      values(invitation.project_id, auth.uid(), invitation.role)
      on conflict (project_id, user_id) do update set
        role = case when project_members.revoked_at is null then project_members.role else excluded.role end,
        revoked_at = null;
    update public.project_invites set redeemed_by = auth.uid(), redeemed_at = now() where project_invites.id = invitation.id;
  end if;
  if not public.is_project_member(invitation.project_id) then raise exception 'Membership revoked'; end if;
  return query select p.id, p.title from public.projects p where p.id = invitation.project_id;
end;
$$;
revoke all on function public.create_project_invite(uuid, text) from public, anon;
revoke all on function public.redeem_project_invite(text) from public, anon;
grant execute on function public.create_project_invite(uuid, text) to authenticated;
grant execute on function public.redeem_project_invite(text) to authenticated;
drop policy "members read invites" on public.project_invites;
create policy "owners read invites" on public.project_invites for select to authenticated using (
  exists(select 1 from public.project_members m where m.project_id = project_invites.project_id
    and m.user_id = auth.uid() and m.role = 'owner' and m.revoked_at is null)
);
