-- Each login identifier receives its own fixed 15-minute lockout. Repeated
-- lockouts no longer multiply the duration, and active legacy lockouts are
-- capped at 15 minutes from the failed attempt that triggered them.
create or replace function public.register_failed_login(p_identifier text, p_max_attempts integer default 3, p_lock_minutes integer default 15)
returns public.login_attempts language plpgsql security definer set search_path = public as $$
declare
  v_key text := lower(btrim(p_identifier));
  v_rec public.login_attempts;
begin
  insert into public.login_attempts (identifier) values (v_key) on conflict (identifier) do nothing;
  select * into v_rec from public.login_attempts where identifier = v_key for update;
  if v_rec.locked_until is not null and v_rec.locked_until > now() then return v_rec; end if;
  if v_rec.locked_until is not null then
    v_rec.failed_count := 0;
    v_rec.locked_until := null;
  end if;
  v_rec.failed_count := v_rec.failed_count + 1;
  v_rec.last_failed_at := now();
  if v_rec.failed_count >= p_max_attempts then
    v_rec.lockout_count := v_rec.lockout_count + 1;
    v_rec.locked_until := now() + make_interval(mins => p_lock_minutes);
  end if;
  update public.login_attempts
    set failed_count = v_rec.failed_count, lockout_count = v_rec.lockout_count,
        locked_until = v_rec.locked_until, last_failed_at = v_rec.last_failed_at
    where identifier = v_key;
  return v_rec;
end;
$$;
update public.login_attempts set locked_until = last_failed_at + interval '15 minutes'
where locked_until > now() and last_failed_at is not null and locked_until > last_failed_at + interval '15 minutes';
