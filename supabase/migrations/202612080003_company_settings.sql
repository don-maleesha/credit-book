begin;

-- Settings > Companies (FR-31): the owner adds, edits, orders, deactivates and reactivates companies.
-- Companies are never deleted.

-- Every company for the Settings screen, inactive ones included, with how many open bills each has.
create function public.credit_book_companies()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage companies' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'name', s.name, 'billPrefix', s.bill_prefix, 'sortOrder', s.sort_order, 'active', s.active,
    'shops', (select count(*) from public.customer_companies cc where cc.company_id = s.id and cc.active),
    'openBills', (select count(*) from public.bills b where b.company_id = s.id and public.bill_balance(b.reference) > 0)
  ) order by s.active desc, s.sort_order nulls last, s.name), '[]') from public.companies s);
end;
$$;

create function public.add_company(name text, bill_prefix text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  new_id integer;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage companies' using errcode = '42501';
  end if;
  if coalesce(btrim(name), '') = '' or upper(btrim(coalesce(bill_prefix, ''))) !~ '^[A-Z]{2,4}$' then
    raise exception 'Enter a name and a bill prefix of 2 to 4 letters' using errcode = '22023';
  end if;
  if exists (select 1 from public.companies s where lower(s.name) = lower(btrim(add_company.name))) then
    raise exception 'A company named % already exists', btrim(add_company.name) using errcode = '23505';
  end if;
  insert into public.companies (name, bill_prefix, sort_order)
    values (btrim(name), upper(btrim(bill_prefix)),
      (select coalesce(max(sort_order), 0) + 1 from public.companies))
    returning id into new_id;
  return new_id;
exception when unique_violation then
  if exists (select 1 from public.companies s where lower(s.name) = lower(btrim(add_company.name))) then
    raise exception 'A company named % already exists', btrim(add_company.name) using errcode = '23505';
  end if;
  raise exception 'Bill prefix % is already used by another company', upper(btrim(add_company.bill_prefix)) using errcode = '23505';
end;
$$;

-- Rename or change the prefix. Bills keep a copy of the company name (from 202612010001); it is
-- refreshed here so lists, statements and cash payments, which match on that copy, follow the rename.
create function public.update_company(company_id integer, name text, bill_prefix text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  new_name text := btrim(name);
  new_prefix text := upper(btrim(coalesce(bill_prefix, '')));
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage companies' using errcode = '42501';
  end if;
  if coalesce(new_name, '') = '' or new_prefix !~ '^[A-Z]{2,4}$' then
    raise exception 'Enter a name and a bill prefix of 2 to 4 letters' using errcode = '22023';
  end if;
  if exists (select 1 from public.companies s where lower(s.name) = lower(new_name) and s.id <> update_company.company_id) then
    raise exception 'A company named % already exists', new_name using errcode = '23505';
  end if;
  if exists (select 1 from public.companies s where s.bill_prefix = new_prefix and s.id <> update_company.company_id) then
    raise exception 'Bill prefix % is already used by another company', new_prefix using errcode = '23505';
  end if;
  update public.companies s set name = new_name, bill_prefix = new_prefix, updated_at = now(), updated_by = auth.uid()
    where s.id = update_company.company_id;
  if not found then
    raise exception 'Company not found' using errcode = '22023';
  end if;
  update public.bills b set company = new_name where b.company_id = update_company.company_id and b.company <> new_name;
end;
$$;

-- Order in the company switcher: the ids in the order wanted. Every company must be listed once.
create function public.set_company_order(company_ids integer[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage companies' using errcode = '42501';
  end if;
  if coalesce(cardinality(company_ids), 0) <> (select count(*) from public.companies)
    or (select count(distinct id) from unnest(company_ids) as id where id in (select s.id from public.companies s))
      <> (select count(*) from public.companies) then
    raise exception 'List every company exactly once' using errcode = '22023';
  end if;
  update public.companies s set sort_order = list.position, updated_at = now(), updated_by = auth.uid()
    from unnest(company_ids) with ordinality as list(id, position)
    where s.id = list.id and s.sort_order is distinct from list.position;
end;
$$;

-- FR-31: deactivate only with no open bills; reactivate any time. Old bills stay visible either way.
create function public.set_company_active(company_id integer, active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  open_count integer;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage companies' using errcode = '42501';
  end if;
  if active is null then
    raise exception 'Say whether the company is active' using errcode = '22023';
  end if;
  if not active then
    select count(*) into open_count from public.bills b
      where b.company_id = set_company_active.company_id and public.bill_balance(b.reference) > 0;
    if open_count > 0 then
      raise exception 'This company still has % open bills', open_count using errcode = '55000';
    end if;
  end if;
  update public.companies s set active = set_company_active.active, updated_at = now(), updated_by = auth.uid()
    where s.id = set_company_active.company_id;
  if not found then
    raise exception 'Company not found' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.credit_book_companies(), public.add_company(text, text),
  public.update_company(integer, text, text), public.set_company_order(integer[]),
  public.set_company_active(integer, boolean) from public, anon, authenticated;
grant execute on function public.credit_book_companies(), public.add_company(text, text),
  public.update_company(integer, text, text), public.set_company_order(integer[]),
  public.set_company_active(integer, boolean) to authenticated;

commit;
