-- Last step, part 1: usernames, names and deactivation for staff (FR-27 to FR-29).
-- The login itself (password hash) stays in Supabase Auth. This file holds who the person is, their
-- role, and whether they may still use Credit Book. No data is added.
begin;

-- ---------------------------------------------------------------------------------------------
-- staff becomes staff_members, with everyone who ever had access. public.staff is now a view of the
-- active people only. Every function already asks "is the caller in public.staff?", so switching a
-- person off refuses them everywhere at once, without changing those functions.
-- ---------------------------------------------------------------------------------------------
alter table public.staff rename to staff_members;
alter table public.staff_members
  -- Null for an account that signs in with a real email (the first owner). Fixed once created.
  add column username text unique check (
    username ~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$' and length(username) between 3 and 30),
  add column name text not null default '',
  add column active boolean not null default true,
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid;

-- A login that belongs to a staff member cannot be deleted: their name stays on what they recorded.
alter table public.staff_members drop constraint staff_user_id_fkey;
alter table public.staff_members add constraint staff_members_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete restrict;

create view public.staff as select user_id, role from public.staff_members where active;
-- Supabase gives new views to the API roles; this one is for the functions only.
revoke all on public.staff from public, anon, authenticated;

create trigger audit after insert or update or delete on public.staff_members
  for each row execute function public.audit_row('user_id');

-- ---------------------------------------------------------------------------------------------
-- Users (FR-28), owner only.
-- ---------------------------------------------------------------------------------------------
create function public.credit_book_users()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage users' using errcode = '42501';
  end if;
  -- signIn is what the person types to sign in: their username, or their email if they have none.
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.user_id, 'name', m.name, 'signIn', coalesce(m.username, u.email), 'role', m.role,
      'active', m.active, 'isYou', m.user_id = auth.uid()
    ) order by m.active desc, lower(coalesce(nullif(m.name, ''), m.username, u.email))), '[]'::jsonb)
    from public.staff_members m join auth.users u on u.id = m.user_id);
end;
$$;

-- Every change to a user starts here. The lock makes changes wait for each other, so two owners
-- cannot switch each other off at the same moment and leave the business without one.
create function public.lock_users_as_owner()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage users' using errcode = '42501';
  end if;
  lock table public.staff_members in share row exclusive mode;
  -- Asked again: the caller may have been switched off while waiting.
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage users' using errcode = '42501';
  end if;
end;
$$;

-- Gives a new login its name and role. The login is created first, by the Edge Function, because only
-- Supabase Auth may store passwords; its hidden email must be the username at the domain below.
create function public.add_user(user_id uuid, username text, name text, role text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  clean_username text := lower(btrim(coalesce(add_user.username, '')));
  clean_name text := btrim(coalesce(add_user.name, ''));
begin
  perform public.lock_users_as_owner();
  if clean_username !~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$' or length(clean_username) not between 3 and 30 then
    raise exception 'A username has 3 to 30 letters and digits, and starts with a letter' using errcode = '22023';
  end if;
  if clean_name = '' then
    raise exception 'Enter a name' using errcode = '22023';
  end if;
  if coalesce(add_user.role, '') not in ('owner', 'clerk') then
    raise exception 'Choose a role' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_members m where m.username = clean_username) then
    raise exception 'The username % is already used', clean_username using errcode = '23505';
  end if;
  if not exists (select 1 from auth.users u where u.id = add_user.user_id
      and u.email = clean_username || '@users.creditbook.invalid') then
    raise exception 'This login does not match the username' using errcode = '22023';
  end if;
  insert into public.staff_members (user_id, username, name, role)
    values (add_user.user_id, clean_username, clean_name, add_user.role);
end;
$$;

create function public.update_user(user_id uuid, name text, role text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(update_user.name, ''));
begin
  perform public.lock_users_as_owner();
  if clean_name = '' then
    raise exception 'Enter a name' using errcode = '22023';
  end if;
  if coalesce(update_user.role, '') not in ('owner', 'clerk') then
    raise exception 'Choose a role' using errcode = '22023';
  end if;
  -- Only an active owner gets here, so refusing this always leaves at least one.
  if update_user.user_id = auth.uid() and update_user.role <> 'owner' then
    raise exception 'You cannot remove your own owner role' using errcode = '55000';
  end if;
  update public.staff_members m
    set name = clean_name, role = update_user.role, updated_at = now(), updated_by = auth.uid()
    where m.user_id = update_user.user_id;
  if not found then
    raise exception 'User not found' using errcode = '22023';
  end if;
end;
$$;

create function public.set_user_active(user_id uuid, active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.lock_users_as_owner();
  if set_user_active.active is null then
    raise exception 'Say whether the user is active' using errcode = '22023';
  end if;
  if set_user_active.user_id = auth.uid() and not set_user_active.active then
    raise exception 'You cannot deactivate yourself' using errcode = '55000';
  end if;
  perform set_config('credit_book.action', case when set_user_active.active then 'reactivate' else 'deactivate' end, true);
  update public.staff_members m
    set active = set_user_active.active, updated_at = now(), updated_by = auth.uid()
    where m.user_id = set_user_active.user_id and m.active <> set_user_active.active;
  if not found and not exists (select 1 from public.staff_members m where m.user_id = set_user_active.user_id) then
    raise exception 'User not found' using errcode = '22023';
  end if;
  perform set_config('credit_book.action', '', true);
end;
$$;

-- Passwords (FR-29) are changed in Supabase Auth. This writes down that it happened, never the
-- password. After an owner's reset the person is signed out everywhere, in case someone else knew it.
create function public.record_password_change(user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  own boolean := record_password_change.user_id = auth.uid();
begin
  if not exists (select 1 from public.staff s where s.user_id = auth.uid() and (s.role = 'owner' or own)) then
    raise exception 'Only the owner can reset a password' using errcode = '42501';
  end if;
  insert into public.audit_log (user_id, entity, entity_id, action, after)
    select auth.uid(), 'staff_members', m.user_id::text,
      case when own then 'password changed' else 'password reset' end,
      jsonb_build_object('username', m.username, 'name', m.name)
    from public.staff_members m where m.user_id = record_password_change.user_id;
  if not found then
    raise exception 'User not found' using errcode = '22023';
  end if;
  if not own then
    delete from auth.sessions s where s.user_id = record_password_change.user_id;
  end if;
end;
$$;

revoke all on function public.lock_users_as_owner(), public.credit_book_users(), public.add_user(uuid, text, text, text),
  public.update_user(uuid, text, text), public.set_user_active(uuid, boolean), public.record_password_change(uuid)
  from public, anon, authenticated;
grant execute on function public.credit_book_users(), public.add_user(uuid, text, text, text),
  public.update_user(uuid, text, text), public.set_user_active(uuid, boolean), public.record_password_change(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The start-up data also says who is signed in, so the app can show a name instead of an email.
-- ---------------------------------------------------------------------------------------------
create or replace function public.credit_book_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'isOwner', (select role = 'owner' from public.staff where user_id = auth.uid()),
    'userName', (select coalesce(nullif(name, ''), username, '') from public.staff_members where user_id = auth.uid()),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name)
      order by sort_order nulls last, name), '[]') from public.companies where active),
    'banks', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)), '[]')
      from public.banks where active),
    'chequeNumberLength', coalesce((select (value #>> '{}')::integer from public.app_settings
      where key = 'cheque_number_length'), 6),
    'nextBillReference', (select 'BL-' || lpad(n::text, greatest(6, length(n::text)), '0')
      from (select case when is_called then last_value + 1 else last_value end as n from public.bill_reference_number) s),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'shop', c.shop_name, 'town', c.town, 'ownerName', c.owner_name,
      'phone', c.phone, 'route', c.route, 'creditLimit', c.credit_limit, 'creditPeriod', c.credit_period_days,
      'companyIds', coalesce((select jsonb_agg(company_id order by company_id) from public.customer_companies
        where customer_id = c.id and active), '[]'),
      'blacklist', case when c.blacklist_reason is null then null else jsonb_build_object(
        'reason', c.blacklist_reason, 'on', c.blacklisted_on, 'companyIds', to_jsonb(c.blacklist_company_ids)) end
    ) order by c.shop_name, c.town), '[]') from public.customers c)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- The audit log (FR-46) shows names, keeps people who have left in its filter, and finds a user's
-- own record by username or name.
-- ---------------------------------------------------------------------------------------------
create or replace function public.credit_book_audit_log(
  entity_name text default '', record_text text default '', user_filter uuid default null,
  date_from date default null, date_to date default null, page_size integer default 50, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  needle text := nullif(btrim(coalesce(record_text, '')), '');
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can view the audit log' using errcode = '42501';
  end if;
  -- Literal text: % and _ typed by the owner match themselves.
  needle := replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_');
  return (
    with found as (
      select l.* from public.audit_log l
      where (coalesce(entity_name, '') = '' or l.entity = entity_name)
        and (user_filter is null or l.user_id = user_filter)
        and (date_from is null or l.at >= (date_from::timestamp at time zone 'Asia/Colombo'))
        and (date_to is null or l.at < ((date_to + 1)::timestamp at time zone 'Asia/Colombo'))
        and (needle is null or l.entity_id ilike needle || '%'
          or coalesce(l.after, l.before) ->> 'bill_no' ilike needle
          or coalesce(l.after, l.before) ->> 'bill_reference' ilike needle || '%'
          or coalesce(l.after, l.before) ->> 'shop_name' ilike '%' || needle || '%'
          or (l.entity = 'staff_members' and (coalesce(l.after, l.before) ->> 'username' ilike needle || '%'
            or coalesce(l.after, l.before) ->> 'name' ilike '%' || needle || '%')))
    )
    select jsonb_build_object(
      'count', (select count(*) from found),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', f.id, 'at', f.at, 'user', coalesce(nullif(m.name, ''), u.email), 'entity', f.entity, 'entityId', f.entity_id,
          'action', f.action, 'before', f.before, 'after', f.after, 'reason', f.reason) order by f.id desc)
        from (select * from found order by id desc
              limit greatest(1, least(coalesce(page_size, 50), 200)) offset greatest(coalesce(page_offset, 0), 0)) f
        left join auth.users u on u.id = f.user_id
        left join public.staff_members m on m.user_id = f.user_id), '[]'::jsonb),
      -- People who have left stay in the list. "email" is the label to show: the name, if there is one.
      'users', (select coalesce(jsonb_agg(jsonb_build_object('id', s.user_id, 'email', coalesce(nullif(s.name, ''), u.email, s.user_id::text))
          order by coalesce(nullif(s.name, ''), u.email)), '[]'::jsonb)
        from public.staff_members s left join auth.users u on u.id = s.user_id)
    )
  );
end;
$$;

commit;
