-- System-wide lockout for the single shared master code. Serializing verification
-- prevents concurrent requests from bypassing the three-attempt limit.
create table if not exists public.master_code_lockout (
  singleton boolean primary key default true check (singleton),
  failed_count integer not null default 0,
  locked_until timestamptz
);
alter table public.master_code_lockout enable row level security;
revoke all on public.master_code_lockout from public, anon, authenticated;
insert into public.master_code_lockout (singleton) values (true) on conflict do nothing;

create or replace function public.master_code_lock_status()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('locked', coalesce(locked_until > now(), false),
    'retry_after_seconds', greatest(0, ceil(extract(epoch from (locked_until - now())))::integer))
  from public.master_code_lockout where singleton = true;
$$;

create or replace function public.attempt_master_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare state public.master_code_lockout%rowtype; failures integer; remaining integer;
begin
  select * into state from public.master_code_lockout where singleton = true for update;
  if state.locked_until > now() then
    remaining := greatest(1, ceil(extract(epoch from (state.locked_until - now())))::integer);
    return jsonb_build_object('valid', false, 'locked', true, 'retry_after_seconds', remaining);
  end if;
  if state.locked_until is not null then
    update public.master_code_lockout set failed_count = 0, locked_until = null where singleton = true;
    state.failed_count := 0;
  end if;
  if public.verify_master_code(coalesce(p_code, '')) then
    update public.master_code_lockout set failed_count = 0, locked_until = null where singleton = true;
    return jsonb_build_object('valid', true, 'locked', false, 'retry_after_seconds', 0);
  end if;
  failures := state.failed_count + 1;
  if failures >= 3 then
    update public.master_code_lockout set failed_count = failures, locked_until = now() + interval '15 minutes' where singleton = true;
    return jsonb_build_object('valid', false, 'locked', true, 'retry_after_seconds', 900, 'attempts_remaining', 0);
  end if;
  update public.master_code_lockout set failed_count = failures where singleton = true;
  return jsonb_build_object('valid', false, 'locked', false, 'retry_after_seconds', 0, 'attempts_remaining', 3 - failures);
end;
$$;
revoke all on function public.master_code_lock_status() from public, anon, authenticated;
revoke all on function public.attempt_master_code(text) from public, anon, authenticated;
grant execute on function public.master_code_lock_status() to service_role;
grant execute on function public.attempt_master_code(text) to service_role;
