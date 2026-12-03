begin;

create table public.companies (
  id integer generated always as identity primary key,
  name text not null unique,
  bill_prefix text not null unique,
  active boolean not null default true
);
insert into public.companies (name, bill_prefix) values
  ('Raigam', 'RG'), ('Wijaya Products', 'WP'), ('Prima', 'PR'), ('Samahan', 'SM');

create table public.customers (
  id integer generated always as identity primary key,
  shop_name text not null check (btrim(shop_name) <> ''),
  town text not null check (btrim(town) <> ''),
  owner_name text not null,
  phone text not null,
  route text not null,
  credit_limit integer not null default 0 check (credit_limit >= 0),
  credit_period_days integer not null default 30 check (credit_period_days between 0 and 3650)
);
create unique index customer_name_town on public.customers (lower(shop_name), lower(town));

create table public.customer_companies (
  customer_id integer not null references public.customers(id),
  company_id integer not null references public.companies(id),
  primary key (customer_id, company_id)
);

alter table public.bills
  drop constraint bills_company_check,
  add column bill_no text,
  add column customer_id integer,
  add column company_id integer,
  add column credit_period_days integer,
  add constraint bill_customer_company foreign key (customer_id, company_id)
    references public.customer_companies(customer_id, company_id) match full,
  add constraint bill_printed_number unique (company_id, bill_no);

alter table public.companies enable row level security;
alter table public.customers enable row level security;
alter table public.customer_companies enable row level security;
revoke all on public.companies, public.customers, public.customer_companies from public, anon, authenticated;

create sequence public.bill_reference_number;
revoke all on sequence public.bill_reference_number from public, anon, authenticated;

create function public.credit_book_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'isOwner', (select role = 'owner' from public.staff where user_id = auth.uid()),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from public.companies where active),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'shop', c.shop_name, 'town', c.town, 'ownerName', c.owner_name,
      'phone', c.phone, 'route', c.route, 'creditLimit', c.credit_limit, 'creditPeriod', c.credit_period_days,
      'companyIds', (select jsonb_agg(company_id order by company_id) from public.customer_companies where customer_id = c.id)
    ) order by c.shop_name, c.town), '[]') from public.customers c)
  );
end;
$$;

create function public.add_customer(
  shop_name text, town text, owner_name text, phone text, route text,
  company_ids integer[], credit_limit integer default 0, credit_period integer default 30
)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  staff_role text;
  new_id integer;
begin
  select role into staff_role from public.staff where user_id = auth.uid();
  if staff_role is null or (staff_role <> 'owner' and (credit_limit <> 0 or credit_period <> 30)) then
    raise exception 'Only the owner can set credit terms' using errcode = '42501';
  end if;
  if coalesce(btrim(shop_name), '') = '' or coalesce(btrim(town), '') = ''
    or coalesce(cardinality(company_ids), 0) = 0
    or (select count(*) from public.companies where active and id = any(company_ids)) <> cardinality(company_ids)
    or credit_limit is null or credit_limit < 0 or credit_period is null or credit_period not between 0 and 3650 then
    raise exception 'Check shop name, town, companies and credit terms' using errcode = '22023';
  end if;
  insert into public.customers (shop_name, town, owner_name, phone, route, credit_limit, credit_period_days)
    values (btrim(shop_name), btrim(town), btrim(coalesce(owner_name, '')), btrim(coalesce(phone, '')),
      btrim(coalesce(route, '')), credit_limit, credit_period) returning id into new_id;
  insert into public.customer_companies select new_id, unnest(company_ids);
  return new_id;
end;
$$;

create function public.add_bill(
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
    where cc.customer_id = shop_id and cc.company_id = supplier_id and s.active;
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

revoke all on function public.credit_book_catalog(),
  public.add_customer(text, text, text, text, text, integer[], integer, integer),
  public.add_bill(integer, integer, text, date, integer, integer) from public, anon, authenticated;
grant execute on function public.credit_book_catalog(),
  public.add_customer(text, text, text, text, text, integer[], integer, integer),
  public.add_bill(integer, integer, text, date, integer, integer) to authenticated;

create or replace function public.record_cash_payment(
  request_key uuid,
  shop_name text,
  company_name text,
  bill_references text[],
  amount_minor integer,
  payment_date date
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  references_sorted text[];
  payload jsonb;
  existing_payment public.payments%rowtype;
  receipt text;
  bill record;
  remaining integer := amount_minor;
  applied integer;
begin
  if not exists (select 1 from public.staff where user_id = actor) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;

  if request_key is null or shop_name is null or company_name is null
    or amount_minor is null or amount_minor <= 0
    or payment_date is null or not isfinite(payment_date)
    or payment_date > (now() at time zone 'Asia/Colombo')::date
    or coalesce(cardinality(bill_references), 0) = 0 then
    raise exception 'Invalid cash payment' using errcode = '22023';
  end if;

  select array_agg(distinct ref order by ref) into references_sorted
    from unnest(bill_references) as selected(ref) where ref is not null;
  if cardinality(references_sorted) is distinct from cardinality(bill_references) then
    raise exception 'Invalid bill selection' using errcode = '22023';
  end if;

  payload := jsonb_build_array(shop_name, company_name, references_sorted, amount_minor, payment_date);
  perform pg_advisory_xact_lock(1807281, hashtext(request_key::text));
  select * into existing_payment from public.payments where request_id = request_key;
  if found then
    if existing_payment.recorded_by is distinct from actor
      or existing_payment.request_payload is distinct from payload then
      raise exception 'Payment request conflicts with an earlier submission' using errcode = '22023';
    end if;
    return existing_payment.reference;
  end if;

  -- Lock in a consistent order before reading balances so concurrent payments cannot over-allocate.
  perform 1 from public.bills
    where reference = any(references_sorted) and shop = shop_name and company = company_name
    order by reference for update;
  if (select count(*) from public.bills
      where reference = any(references_sorted) and shop = shop_name and company = company_name)
      <> cardinality(references_sorted) then
    raise exception 'Selected bills must belong to the same shop and company' using errcode = '22023';
  end if;

  if (select count(distinct coalesce(customer_id, 0)) from public.bills where reference = any(references_sorted)) <> 1 then
    raise exception 'Selected bills must belong to the same customer' using errcode = '22023';
  end if;

  receipt := 'CASH-' || nextval('public.cash_receipt_number');
  insert into public.payments (reference, state, received_on, recorded_at, recorded_by, request_id, request_payload)
    values (receipt, 'cash', payment_date, now(), actor, request_key, payload);

  for bill in
    select b.reference, b.amount - coalesce((
      select sum(a.amount) from public.allocations a
      join public.payments p on p.reference = a.payment_reference
      where a.bill_reference = b.reference and p.state <> 'bounced'
    ), 0) as balance
    from public.bills b
    where b.reference = any(references_sorted)
    order by coalesce(b.bill_date, b.due_date), b.reference collate "C"
  loop
    exit when remaining = 0;
    applied := greatest(0, least(remaining, bill.balance))::integer;
    if applied > 0 then
      insert into public.allocations (bill_reference, payment_reference, amount)
        values (bill.reference, receipt, applied);
      remaining := remaining - applied;
    end if;
  end loop;

  if remaining > 0 then
    raise exception 'Amount exceeds the selected bills'' outstanding balance' using errcode = 'P0001';
  end if;
  return receipt;
end;
$$;

create or replace function public.credit_book_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'bills', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'reference', reference, 'shop', shop, 'company', company, 'customerId', customer_id, 'billNo', bill_no,
        'billDate', coalesce(bill_date, due_date), 'dueDate', due_date, 'amount', amount
      ) order by due_date, reference), '[]'::jsonb) from public.bills
    ),
    'allocations', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'billReference', a.bill_reference, 'amount', a.amount, 'state', p.state
      )), '[]'::jsonb)
      from public.allocations a join public.payments p on p.reference = a.payment_reference
    )
  );
end;
$$;

commit;
