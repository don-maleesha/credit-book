-- Step 10: the audit log screen (FR-46) and the opening-balance import (FR-47).
-- FR-45 (every change logged) was built in 202612090001; this adds the owner's view of it.
-- The import adds shops, open bills, what was already paid on them and uncleared cheques from
-- the owner's spreadsheet, all in one transaction: either every row is saved or none is.
-- No data is added.
begin;

-- ---------------------------------------------------------------------------------------------
-- Import batches: one row per imported file, so imported records can be traced back to it.
-- ---------------------------------------------------------------------------------------------
create table public.import_batches (
  id integer generated always as identity primary key,
  file_name text not null check (btrim(file_name) <> ''),
  shops integer not null default 0,
  bills integer not null default 0,
  payments integer not null default 0,
  cheques integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.import_batches enable row level security;
revoke all on public.import_batches from public, anon, authenticated;
create trigger audit after insert or update or delete on public.import_batches for each row execute function public.audit_row('id');

-- The import sets credit_book.import_batch for its transaction, so the shops, bills and payments it
-- adds through add_customer, add_bill and record_payment carry the batch from the start (and are
-- logged once, as added).
alter table public.customers add column import_batch_id integer references public.import_batches(id)
  default nullif(current_setting('credit_book.import_batch', true), '')::integer;
alter table public.bills add column import_batch_id integer references public.import_batches(id)
  default nullif(current_setting('credit_book.import_batch', true), '')::integer;
alter table public.payments add column import_batch_id integer references public.import_batches(id)
  default nullif(current_setting('credit_book.import_batch', true), '')::integer;

-- Opening payments: what a shop had already paid on a bill before Credit Book, OB-000123.
-- They have no received date, so the Collections report and "collected this month" leave them out:
-- that money was counted before go-live.
create sequence public.opening_payment_number;
revoke all on sequence public.opening_payment_number from public, anon, authenticated;

-- payments_json gains opening, so screens can name an opening payment.
create or replace function public.payments_json(payment_references text[])
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reference', p.reference, 'customerId', p.customer_id, 'company', s.name, 'method', p.method,
    'amount', coalesce(p.amount, (select sum(a.amount) from public.allocations a where a.payment_reference = p.reference)),
    'receivedOn', p.received_on, 'state', p.state,
    'opening', p.import_batch_id is not null and p.state = 'cash',
    'reversed', case when p.reversed_at is null then null else jsonb_build_object(
      'on', (p.reversed_at at time zone 'Asia/Colombo')::date, 'reason', p.reversal_reason) end,
    'cheque', case when c.payment_reference is null then null else jsonb_build_object(
      'no', c.cheque_no, 'bank', k.name, 'branch', c.branch, 'date', c.cheque_date,
      'depositedOn', c.deposited_on, 'clearedOn', c.cleared_on, 'bouncedOn', c.bounced_on,
      'bounceReason', c.bounce_reason, 'redepositOf', c.redeposit_of,
      -- The active payment that presented this returned cheque again, if any.
      'redepositedAs', (select r.payment_reference from public.cheques r
        join public.payments q on q.reference = r.payment_reference
        where r.redeposit_of = p.reference and q.reversed_at is null
        order by r.payment_reference desc limit 1)) end,
    -- billNo, so a list can name the bills without loading them.
    'allocations', coalesce((select jsonb_agg(jsonb_build_object('bill', a.bill_reference, 'amount', a.amount,
      'billNo', coalesce(b.bill_no, b.reference)) order by a.bill_reference)
      from public.allocations a join public.bills b on b.reference = a.bill_reference
      where a.payment_reference = p.reference), '[]'::jsonb)
  ) order by u.n), '[]'::jsonb)
  from unnest(payment_references) with ordinality as u(reference, n)
  join public.payments p on p.reference = u.reference
  left join public.companies s on s.id = p.company_id
  left join public.cheques c on c.payment_reference = p.reference
  left join public.banks k on k.id = c.bank_id
$$;
revoke all on function public.payments_json(text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- FR-46: the audit log, newest first, one page at a time, owner only. record_text matches the
-- record's reference or id, a printed bill number, a shop name, or the bill a payment was put on.
-- ---------------------------------------------------------------------------------------------
create index audit_log_user on public.audit_log (user_id, id);

create function public.credit_book_audit_log(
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
          or coalesce(l.after, l.before) ->> 'shop_name' ilike '%' || needle || '%')
    )
    select jsonb_build_object(
      'count', (select count(*) from found),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', f.id, 'at', f.at, 'user', u.email, 'entity', f.entity, 'entityId', f.entity_id,
          'action', f.action, 'before', f.before, 'after', f.after, 'reason', f.reason) order by f.id desc)
        from (select * from found order by id desc
              limit greatest(1, least(coalesce(page_size, 50), 200)) offset greatest(coalesce(page_offset, 0), 0)) f
        left join auth.users u on u.id = f.user_id), '[]'::jsonb),
      'users', (select coalesce(jsonb_agg(jsonb_build_object('id', s.user_id, 'email', coalesce(u.email, s.user_id::text))
          order by u.email), '[]'::jsonb)
        from public.staff s left join auth.users u on u.id = s.user_id)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- FR-47: printed bill numbers already in Credit Book, for the import preview.
-- lookups: [{"company": "Raigam", "no": "RG-1043"}, ...]
-- ---------------------------------------------------------------------------------------------
create function public.credit_book_bill_numbers(lookups jsonb)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('company', s.name, 'no', b.bill_no, 'reference', b.reference,
        'customerId', b.customer_id, 'balance', public.bill_balance(b.reference))), '[]'::jsonb)
    from (select distinct l ->> 'company' as company, l ->> 'no' as no
          from jsonb_array_elements(case when jsonb_typeof(lookups) = 'array' then lookups else '[]'::jsonb end) l) w
    join public.companies s on s.name = w.company
    join public.bills b on b.company_id = s.id and b.bill_no = w.no
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- FR-47: the import itself, owner only. Every row carries its row number in the file ("row"),
-- so an error names the sheet and row. Amounts are in cents.
-- shops:   [{row, name, town, owner, phone, route, companies: [names], limit, days}]
--          A shop already in Credit Book (same name and town) is not changed, except that
--          companies it does not deal with yet are added.
-- bills:   [{row, shop, town, company, no, date, days, amount, paid}]
--          days empty: the shop's credit period. paid: what was paid before go-live, recorded
--          as an opening payment OB-000123 with no received date.
-- cheques: [{row, shop, town, company, no, bank, branch, date, received, amount, status, deposited, bills: [numbers]}]
--          status 'in_hand' or 'deposited'. Recorded like any cheque, then marked deposited on
--          the given day (today if empty).
-- ---------------------------------------------------------------------------------------------
create function public.import_opening_balances(file_name text, shops jsonb, bills jsonb, cheques jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := auth.uid();
  today date := (now() at time zone 'Asia/Colombo')::date;
  batch integer;
  item jsonb;
  sheet text;
  shop_key integer;
  supplier integer;
  supplier_ids integer[];
  names text[];
  numbers text[];
  refs text[];
  bill_ref text;
  receipt text;
  sequence_value text;
  paid integer;
  bill_amount integer;
  bank integer;
  on_day date;
  counts integer[] := array[0, 0, 0, 0];
begin
  if not exists (select 1 from public.staff where user_id = actor and role = 'owner') then
    raise exception 'Only the owner can import opening balances' using errcode = '42501';
  end if;
  shops := case when jsonb_typeof(shops) = 'array' then shops else '[]'::jsonb end;
  bills := case when jsonb_typeof(bills) = 'array' then bills else '[]'::jsonb end;
  cheques := case when jsonb_typeof(cheques) = 'array' then cheques else '[]'::jsonb end;
  if coalesce(btrim(import_opening_balances.file_name), '') = '' or jsonb_array_length(shops) + jsonb_array_length(bills) + jsonb_array_length(cheques) = 0 then
    raise exception 'The file has no rows to import' using errcode = '22023';
  end if;

  -- Every change below is logged as an import, with the file name as the reason.
  perform set_config('credit_book.action', 'import', true);
  perform set_config('credit_book.reason', 'Opening balances from ' || btrim(import_opening_balances.file_name), true);
  insert into public.import_batches (file_name) values (btrim(import_opening_balances.file_name)) returning id into batch;
  perform set_config('credit_book.import_batch', batch::text, true);

  sheet := 'Shops';
  for item in select value from jsonb_array_elements(shops) loop
    begin
      names := array(select jsonb_array_elements_text(coalesce(item -> 'companies', '[]'::jsonb)));
      supplier_ids := array(select s.id from public.companies s where s.name = any(names) and s.active);
      if cardinality(supplier_ids) <> cardinality(names) or cardinality(names) = 0 then
        raise exception 'List the companies the shop deals with, spelled as in Settings' using errcode = '22023';
      end if;
      select c.id into shop_key from public.customers c
        where lower(c.shop_name) = lower(btrim(item ->> 'name')) and lower(c.town) = lower(btrim(item ->> 'town'));
      if shop_key is null then
        shop_key := public.add_customer(item ->> 'name', item ->> 'town', item ->> 'owner', item ->> 'phone', item ->> 'route',
          supplier_ids, coalesce((item ->> 'limit')::integer, 0), coalesce((item ->> 'days')::integer, 30));
        counts[1] := counts[1] + 1;
      else
        insert into public.customer_companies (customer_id, company_id)
          select shop_key, unnest(supplier_ids) on conflict do nothing;
      end if;
    exception when others then
      raise exception '% row %: %', sheet, item ->> 'row', sqlerrm
        using errcode = case when sqlstate = '42501' then '42501' else '22023' end;
    end;
  end loop;

  sheet := 'Bills';
  for item in select value from jsonb_array_elements(bills) loop
    begin
      select c.id into shop_key from public.customers c
        where lower(c.shop_name) = lower(btrim(item ->> 'shop')) and lower(c.town) = lower(btrim(item ->> 'town'));
      if shop_key is null then
        raise exception 'Shop % in % is not in Credit Book or the Shops sheet', item ->> 'shop', item ->> 'town' using errcode = '22023';
      end if;
      select s.id into supplier from public.companies s where s.name = item ->> 'company';
      if supplier is null then
        raise exception 'Company % is not in Settings', item ->> 'company' using errcode = '22023';
      end if;
      bill_amount := (item ->> 'amount')::integer;
      paid := coalesce((item ->> 'paid')::integer, 0);
      if paid < 0 or paid >= bill_amount then
        raise exception 'Already paid must be less than the bill amount; leave fully paid bills out' using errcode = '22023';
      end if;
      bill_ref := public.add_bill(shop_key, supplier, btrim(item ->> 'no'), (item ->> 'date')::date, bill_amount,
        coalesce((item ->> 'days')::integer, (select c.credit_period_days from public.customers c where c.id = shop_key)));
      counts[2] := counts[2] + 1;
      if paid > 0 then
        sequence_value := nextval('public.opening_payment_number')::text;
        receipt := 'OB-' || lpad(sequence_value, greatest(6, length(sequence_value)), '0');
        insert into public.payments (reference, state, customer_id, company_id, amount, received_on, recorded_at, recorded_by, import_batch_id)
          values (receipt, 'cash', shop_key, supplier, paid, null, now(), actor, batch);
        insert into public.allocations (bill_reference, payment_reference, amount) values (bill_ref, receipt, paid);
        counts[3] := counts[3] + 1;
      end if;
    exception when others then
      raise exception '% row %: %', sheet, item ->> 'row', sqlerrm
        using errcode = case when sqlstate = '42501' then '42501' else '22023' end;
    end;
  end loop;

  sheet := 'Cheques';
  for item in select value from jsonb_array_elements(cheques) loop
    begin
      select c.id into shop_key from public.customers c
        where lower(c.shop_name) = lower(btrim(item ->> 'shop')) and lower(c.town) = lower(btrim(item ->> 'town'));
      if shop_key is null then
        raise exception 'Shop % in % is not in Credit Book or the Shops sheet', item ->> 'shop', item ->> 'town' using errcode = '22023';
      end if;
      select s.id into supplier from public.companies s where s.name = item ->> 'company';
      if supplier is null then
        raise exception 'Company % is not in Settings', item ->> 'company' using errcode = '22023';
      end if;
      select k.id into bank from public.banks k where lower(k.name) = lower(btrim(item ->> 'bank')) and k.active;
      if bank is null then
        raise exception 'Bank % is not in Settings > Banks', item ->> 'bank' using errcode = '22023';
      end if;
      numbers := array(select distinct btrim(n) from jsonb_array_elements_text(coalesce(item -> 'bills', '[]'::jsonb)) as n);
      refs := array(select b.reference from public.bills b
        where b.customer_id = shop_key and b.company_id = supplier and b.bill_no = any(numbers));
      if cardinality(numbers) = 0 or cardinality(refs) <> cardinality(numbers) then
        raise exception 'Give the bill numbers this cheque pays; each must be this shop''s bill with this company' using errcode = '22023';
      end if;
      receipt := public.record_payment(gen_random_uuid(), shop_key, supplier, refs, (item ->> 'amount')::integer,
        coalesce((item ->> 'received')::date, today), 'cheque', item ->> 'no', bank, item ->> 'branch', (item ->> 'date')::date, null);
      if item ->> 'status' = 'deposited' then
        on_day := coalesce((item ->> 'deposited')::date, today);
        if on_day > today or on_day < (item ->> 'date')::date then
          raise exception 'The deposit date must be on or after the cheque date and not after today' using errcode = '22023';
        end if;
        update public.cheques set deposited_on = on_day, deposited_by = actor, updated_at = now(), updated_by = actor
          where payment_reference = receipt;
        update public.payments set state = 'deposited', updated_at = now(), updated_by = actor where reference = receipt;
        insert into public.cheque_events (payment_reference, from_state, to_state, on_date)
          values (receipt, 'in_hand', 'deposited', on_day);
      elsif coalesce(item ->> 'status', 'in_hand') <> 'in_hand' then
        raise exception 'Status must be In hand or Deposited' using errcode = '22023';
      end if;
      counts[4] := counts[4] + 1;
    exception when others then
      raise exception '% row %: %', sheet, item ->> 'row', sqlerrm
        using errcode = case when sqlstate = '42501' then '42501' else '22023' end;
    end;
  end loop;

  update public.import_batches set shops = counts[1], bills = counts[2], payments = counts[3], cheques = counts[4]
    where id = batch;
  perform set_config('credit_book.import_batch', '', true);
  return jsonb_build_object('batch', batch, 'shops', counts[1], 'bills', counts[2], 'payments', counts[3], 'cheques', counts[4]);
end;
$$;

revoke all on function public.credit_book_audit_log(text, text, uuid, date, date, integer, integer),
  public.credit_book_bill_numbers(jsonb), public.import_opening_balances(text, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.credit_book_audit_log(text, text, uuid, date, date, integer, integer),
  public.credit_book_bill_numbers(jsonb), public.import_opening_balances(text, jsonb, jsonb, jsonb)
  to authenticated;

commit;
