-- Keep the original singleton RPCs for older deployments; new deployments use
-- separately serialized counters keyed by the normalized account identifier.
create table if not exists public.master_code_account_lockouts (
  identifier text primary key,
  failed_count integer not null default 0,
  locked_until timestamptz
);
alter table public.master_code_account_lockouts enable row level security;
revoke all on public.master_code_account_lockouts from public, anon, authenticated;

create or replace function public.master_code_account_lock_status(p_identifier text)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('locked', coalesce((select locked_until > now() from public.master_code_account_lockouts where identifier = lower(trim(p_identifier))), false),
    'retry_after_seconds', coalesce((select greatest(0, ceil(extract(epoch from (locked_until - now())))::integer) from public.master_code_account_lockouts where identifier = lower(trim(p_identifier))), 0));
$$;

create or replace function public.attempt_master_code_for_account(p_identifier text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare state public.master_code_account_lockouts%rowtype; failures integer; account_key text := lower(trim(p_identifier));
begin
  if account_key is null or account_key = '' then raise exception 'Account identifier required'; end if;
  insert into public.master_code_account_lockouts (identifier) values (account_key) on conflict do nothing;
  select * into state from public.master_code_account_lockouts where identifier = account_key for update;
  if state.locked_until > now() then
    return jsonb_build_object('valid', false, 'locked', true, 'retry_after_seconds', greatest(1, ceil(extract(epoch from (state.locked_until - now())))::integer));
  end if;
  if state.locked_until is not null then state.failed_count := 0; end if;
  if public.verify_master_code(coalesce(p_code, '')) then
    update public.master_code_account_lockouts set failed_count = 0, locked_until = null where identifier = account_key;
    return jsonb_build_object('valid', true, 'locked', false, 'retry_after_seconds', 0);
  end if;
  failures := state.failed_count + 1;
  if failures >= 3 then
    update public.master_code_account_lockouts set failed_count = failures, locked_until = now() + interval '15 minutes' where identifier = account_key;
    return jsonb_build_object('valid', false, 'locked', true, 'retry_after_seconds', 900, 'attempts_remaining', 0);
  end if;
  update public.master_code_account_lockouts set failed_count = failures, locked_until = null where identifier = account_key;
  return jsonb_build_object('valid', false, 'locked', false, 'retry_after_seconds', 0, 'attempts_remaining', 3 - failures);
end;
$$;
revoke all on function public.master_code_account_lock_status(text) from public, anon, authenticated;
revoke all on function public.attempt_master_code_for_account(text, text) from public, anon, authenticated;
grant execute on function public.master_code_account_lock_status(text) to service_role;
grant execute on function public.attempt_master_code_for_account(text, text) to service_role;
