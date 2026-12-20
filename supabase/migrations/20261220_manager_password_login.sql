-- Keep any newer session and account restrictions in existing installations.
begin;
do $upgrade$
declare
  definition text := pg_get_functiondef('public.account_ready()'::regprocedure);
  old_gate text := $gate$and (role<>'manager' or coalesce(auth.jwt()->>'aal','aal1')='aal2')$gate$;
begin
  if strpos(definition,old_gate)>0 then
    execute replace(definition,old_gate,'');
  elsif definition ilike '%aal2%' then
    raise exception 'Unexpected account readiness policy';
  end if;
  -- Historical restrictive policies still require a school profile.
  if to_regprocedure('public.manager_mfa_ok()') is not null then
    execute $ddl$create or replace function public.manager_mfa_ok() returns boolean
      language sql stable security definer set search_path=public
      as $body$ select exists(select 1 from public.profiles where id=auth.uid()) $body$ $ddl$;
  end if;
end $upgrade$;
create or replace function public.assert_manager_session(p_user uuid,p_session uuid) returns boolean
language plpgsql volatile security definer set search_path=public,pg_catalog
as $manager_session$
declare current_session auth.sessions;
begin
  -- Only the Edge Function can supply these IDs after validating the exact JWT
  -- through native Auth and checking its subject/session/issuer/audience.
  if p_user is null or p_session is null or not exists(
    select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=p_user and p.role='manager' and p.active
      and (nullif(to_jsonb(u)->>'banned_until','') is null or (to_jsonb(u)->>'banned_until')::timestamptz<=clock_timestamp())
      and nullif(to_jsonb(u)->>'deleted_at','') is null
  ) then raise exception 'UNAUTHORIZED'; end if;
  -- Do not wait on a session while another native Auth flow can hold the
  -- opposite identity lock. A busy session fails closed and can be retried.
  select * into current_session from auth.sessions where id=p_session and user_id=p_user for share nowait;
  if not found or (current_session.not_after is not null and current_session.not_after<=clock_timestamp())
    then raise exception 'UNAUTHORIZED'; end if;
  -- Ordinary admin operations separately require must_change_password=false.
  return true;
exception when lock_not_available then raise exception 'UNAUTHORIZED';
end $manager_session$;
revoke execute on function public.assert_manager_session(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assert_manager_session(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
