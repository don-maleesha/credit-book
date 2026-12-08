begin;

-- Step 4: companies and customers (FR-1, FR-3 to FR-8, FR-32).

-- Companies are added by hand (pgAdmin now, Settings later), so remove the four placeholders
-- from 202612030001 unless a shop or bill already uses them.
delete from public.companies c
  where c.name in ('Raigam', 'Wijaya Products', 'Prima', 'Samahan')
    and not exists (select 1 from public.customer_companies cc where cc.company_id = c.id)
    and not exists (select 1 from public.bills b where b.company_id = c.id);

alter table public.companies
  add column sort_order integer,
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid,
  add constraint company_name_present check (btrim(name) <> ''),
  add constraint company_bill_prefix check (bill_prefix ~ '^[A-Z]{2,4}$');
comment on column public.companies.sort_order is 'Order in the company switcher, lowest first; companies without one follow, by name.';

-- FR-32: blacklist is a reminder only. An empty company list means all of the shop's companies.
alter table public.customers
  add column blacklist_reason text,
  add column blacklisted_on date,
  add column blacklisted_by uuid,
  add column blacklist_company_ids integer[] not null default '{}',
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid,
  add constraint blacklist_reason_present check (blacklist_reason is null or btrim(blacklist_reason) <> '');

-- FR-8: a company is removed from a shop by switching the link off, never by deleting it,
-- because the shop's bills (open or paid) still point at it.
alter table public.customer_companies
  add column active boolean not null default true,
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid;

-- Balance of one bill: amount less allocations from payments that have not bounced (BR-1).
create function public.bill_balance(bill_reference text)
returns integer language sql stable security definer set search_path = ''
as $$
  select b.amount - coalesce((
    select sum(a.amount) from public.allocations a
    join public.payments p on p.reference = a.payment_reference
    where a.bill_reference = b.reference and p.state <> 'bounced'
  ), 0)::integer
  from public.bills b where b.reference = bill_balance.bill_reference
$$;
revoke all on function public.bill_balance(text) from public, anon, authenticated;

create or replace function public.credit_book_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'isOwner', (select role = 'owner' from public.staff where user_id = auth.uid()),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name)
      order by sort_order nulls last, name), '[]') from public.companies where active),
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

-- FR-8: edit a customer. Credit terms are owner-only; a company with open bills cannot be removed.
create function public.update_customer(
  customer_id integer, shop_name text, town text, owner_name text, phone text, route text,
  company_ids integer[], credit_limit integer, credit_period integer
)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  staff_role text;
  current_row public.customers%rowtype;
  blocked text;
begin
  select role into staff_role from public.staff where user_id = auth.uid();
  if staff_role is null then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  select * into current_row from public.customers where id = update_customer.customer_id for update;
  if not found then
    raise exception 'Shop not found' using errcode = '22023';
  end if;
  if staff_role <> 'owner' and (credit_limit is distinct from current_row.credit_limit
    or credit_period is distinct from current_row.credit_period_days) then
    raise exception 'Only the owner can set credit terms' using errcode = '42501';
  end if;
  if coalesce(btrim(shop_name), '') = '' or coalesce(btrim(town), '') = ''
    or coalesce(cardinality(company_ids), 0) = 0
    or (select count(distinct id) from public.companies s where s.id = any(company_ids) and (s.active or exists (
      select 1 from public.customer_companies cc where cc.customer_id = update_customer.customer_id
        and cc.company_id = s.id and cc.active))) <> (select count(distinct id) from unnest(company_ids) as id)
    or credit_limit is null or credit_limit < 0 or credit_period is null or credit_period not between 0 and 3650 then
    raise exception 'Check shop name, town, companies and credit terms' using errcode = '22023';
  end if;

  select string_agg(distinct s.name, ', ' order by s.name) into blocked
    from public.customer_companies cc
    join public.companies s on s.id = cc.company_id
    join public.bills b on b.customer_id = cc.customer_id and b.company_id = cc.company_id
    where cc.customer_id = update_customer.customer_id and cc.active and not cc.company_id = any(company_ids)
      and public.bill_balance(b.reference) > 0;
  if blocked is not null then
    raise exception 'Cannot remove % while the shop has open bills with it', blocked using errcode = '55000';
  end if;

  update public.customers set shop_name = btrim(update_customer.shop_name), town = btrim(update_customer.town),
    owner_name = btrim(coalesce(update_customer.owner_name, '')), phone = btrim(coalesce(update_customer.phone, '')),
    route = btrim(coalesce(update_customer.route, '')), credit_limit = update_customer.credit_limit,
    credit_period_days = update_customer.credit_period, updated_at = now(), updated_by = auth.uid()
    where id = update_customer.customer_id;
  update public.customer_companies set active = false, updated_at = now(), updated_by = auth.uid()
    where customer_companies.customer_id = update_customer.customer_id and active and not company_id = any(company_ids);
  insert into public.customer_companies (customer_id, company_id)
    select update_customer.customer_id, id from unnest(company_ids) as id
    on conflict (customer_id, company_id) do update set active = true, updated_at = now(), updated_by = auth.uid()
      where not public.customer_companies.active;
end;
$$;

-- FR-32: owner blacklists a shop, for all its companies or only some, with a reason. Reminder only.
create function public.set_customer_blacklist(customer_id integer, reason text, company_ids integer[] default '{}')
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can blacklist a shop' using errcode = '42501';
  end if;
  if coalesce(btrim(reason), '') = '' or (select count(*) from public.customer_companies cc
      where cc.customer_id = set_customer_blacklist.customer_id and cc.active
        and cc.company_id = any(coalesce(company_ids, '{}'))) <> coalesce(cardinality(company_ids), 0) then
    raise exception 'Give a reason and pick only companies the shop deals with' using errcode = '22023';
  end if;
  update public.customers set blacklist_reason = btrim(reason), blacklist_company_ids = coalesce(company_ids, '{}'),
    blacklisted_on = (now() at time zone 'Asia/Colombo')::date, blacklisted_by = auth.uid(),
    updated_at = now(), updated_by = auth.uid()
    where id = set_customer_blacklist.customer_id;
  if not found then
    raise exception 'Shop not found' using errcode = '22023';
  end if;
end;
$$;

create function public.clear_customer_blacklist(customer_id integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can remove a blacklist' using errcode = '42501';
  end if;
  update public.customers set blacklist_reason = null, blacklist_company_ids = '{}', blacklisted_on = null,
    blacklisted_by = null, updated_at = now(), updated_by = auth.uid()
    where id = clear_customer_blacklist.customer_id;
  if not found then
    raise exception 'Shop not found' using errcode = '22023';
  end if;
end;
$$;

-- New bills need an active link between the shop and the company (FR-8).
create or replace function public.add_bill(
  shop_id integer, supplier_id integer, printed_number text, issued_on date,
  amount_minor integer, credit_period integer
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  shop_label text;
  supplier_label text;
  bill_ref text;
  sequence_value text;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  if coalesce(btrim(printed_number), '') = '' or issued_on is null or not isfinite(issued_on)
    or issued_on > (now() at time zone 'Asia/Colombo')::date
    or amount_minor is null or amount_minor <= 0
    or credit_period is null or credit_period not between 0 and 3650 then
    raise exception 'Check the printed bill number, issue date, amount and credit period' using errcode = '22023';
  end if;
  select c.shop_name, s.name into shop_label, supplier_label
    from public.customer_companies cc
    join public.customers c on c.id = cc.customer_id
    join public.companies s on s.id = cc.company_id
    where cc.customer_id = shop_id and cc.company_id = supplier_id and s.active and cc.active;
  if not found then
    raise exception 'That shop does not deal with the selected company' using errcode = '22023';
  end if;
  sequence_value := nextval('public.bill_reference_number')::text;
  bill_ref := 'BL-' || lpad(sequence_value, greatest(6, length(sequence_value)), '0');
  insert into public.bills (reference, bill_no, customer_id, company_id, shop, company, bill_date, due_date, amount, credit_period_days)
    values (bill_ref, printed_number, shop_id, supplier_id, shop_label, supplier_label, issued_on, issued_on + credit_period, amount_minor, credit_period);
  return bill_ref;
exception when unique_violation then
  select reference into bill_ref from public.bills where company_id = supplier_id and bill_no = printed_number;
  if found then
    raise exception 'Printed bill number already exists (%). Check the printed bill.', bill_ref using errcode = '23505';
  end if;
  raise;
end;
$$;

revoke all on function
  public.update_customer(integer, text, text, text, text, text, integer[], integer, integer),
  public.set_customer_blacklist(integer, text, integer[]),
  public.clear_customer_blacklist(integer) from public, anon, authenticated;
grant execute on function
  public.update_customer(integer, text, text, text, text, text, integer[], integer, integer),
  public.set_customer_blacklist(integer, text, integer[]),
  public.clear_customer_blacklist(integer) to authenticated;

commit;
