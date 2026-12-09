begin;

-- Steps 6 and 7: payments, shop credit, reversal, cheques, banks and the audit log.
-- FR-18 to FR-26, FR-34, FR-35, FR-37, FR-45, BR-1 to BR-3, BR-5 to BR-7, NFR-5, NFR-6.
-- No data is added except the cheque number length setting (6, BR-7). Banks are added by the owner.

-- ---------------------------------------------------------------------------------------------
-- Audit log (FR-45, NFR-6). Append only: rows are written by triggers and cannot be changed.
-- Functions may set credit_book.action and credit_book.reason for the current transaction.
-- ---------------------------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  entity text not null,
  entity_id text not null,
  action text not null,
  before jsonb,
  after jsonb,
  reason text
);
create index audit_log_entity on public.audit_log (entity, entity_id, id);
create index audit_log_at on public.audit_log (at);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from public, anon, authenticated;

create function public.audit_log_append_only() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'The audit log cannot be changed' using errcode = '42501';
end;
$$;
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.audit_log_append_only();

-- tg_argv[0] names the column that identifies the row.
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and old_row = new_row then
    return null;
  end if;
  insert into public.audit_log (user_id, entity, entity_id, action, before, after, reason)
    values (auth.uid(), tg_table_name, coalesce(new_row, old_row) ->> tg_argv[0],
      coalesce(nullif(current_setting('credit_book.action', true), ''), lower(tg_op)),
      old_row, new_row, nullif(current_setting('credit_book.reason', true), ''));
  return null;
end;
$$;
revoke all on function public.audit_log_append_only(), public.audit_row() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Payments (FR-18, FR-22, FR-34, FR-35). The payment now carries its shop, company and amount.
-- method follows state: 'cash' for cash, the cheque status otherwise.
-- amount is null only for payments recorded before this step; their amount is what they allocated.
-- ---------------------------------------------------------------------------------------------
alter table public.payments
  add column method text generated always as (case when state = 'cash' then 'cash' else 'cheque' end) stored,
  add column customer_id integer references public.customers(id),
  add column company_id integer references public.companies(id),
  add column amount integer check (amount > 0),
  add column reversed_at timestamptz,
  add column reversed_by uuid,
  add column reversal_reason text,
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid,
  add constraint payment_reversal_reason check ((reversed_at is null) = (reversal_reason is null));

update public.payments p set amount = a.total, customer_id = a.customer_id, company_id = a.company_id,
    created_at = coalesce(p.recorded_at, p.created_at), created_by = p.recorded_by
  from (select a.payment_reference, sum(a.amount)::integer as total,
      min(b.customer_id) as customer_id, min(b.company_id) as company_id
    from public.allocations a join public.bills b on b.reference = a.bill_reference
    group by a.payment_reference) a
  where a.payment_reference = p.reference;

create index payment_customer_company on public.payments (customer_id, company_id);
create index allocation_payment on public.allocations (payment_reference);

-- FR-34: shop credit applied later is a new allocation, so allocations record when and by whom.
alter table public.allocations
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid;

-- BR-5: one global receipt sequence, RC-000123. CASH-n receipts from record_cash_payment stay as they are.
create sequence public.receipt_number;
revoke all on sequence public.receipt_number from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Banks and settings (FR-19, BR-7).
-- ---------------------------------------------------------------------------------------------
create table public.banks (
  id integer generated always as identity primary key,
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid
);
create unique index bank_name on public.banks (lower(name));

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
-- BR-7: "it is one setting, so it can be changed without code changes".
insert into public.app_settings (key, value) values ('cheque_number_length', '6');

-- ---------------------------------------------------------------------------------------------
-- Cheques (FR-19, FR-23 to FR-26, FR-37, BR-3). Status lives in payments.state:
-- in_hand, deposited, cleared or bounced. Each step records its date and user.
-- ---------------------------------------------------------------------------------------------
create table public.cheques (
  payment_reference text primary key references public.payments(reference),
  cheque_no text not null check (cheque_no ~ '^[0-9]+$'),
  bank_id integer not null references public.banks(id),
  branch text,
  cheque_date date not null,
  deposited_on date,
  deposited_by uuid,
  cleared_on date,
  cleared_by uuid,
  bounced_on date,
  bounced_by uuid,
  bounce_reason text,
  -- BR-7: a returned cheque presented again is a new payment linked to the bounced one.
  redeposit_of text references public.cheques(payment_reference),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid
);
create index cheque_bank_number on public.cheques (bank_id, cheque_no);

-- Every status change, including the owner's undo (undoes points at the event it reversed).
create table public.cheque_events (
  id bigint generated always as identity primary key,
  payment_reference text not null references public.cheques(payment_reference),
  from_state text,
  to_state text not null,
  on_date date not null,
  reason text,
  undoes bigint references public.cheque_events(id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index cheque_event_payment on public.cheque_events (payment_reference, id);

alter table public.banks enable row level security;
alter table public.app_settings enable row level security;
alter table public.cheques enable row level security;
alter table public.cheque_events enable row level security;
revoke all on public.banks, public.app_settings, public.cheques, public.cheque_events
  from public, anon, authenticated;

-- Audit triggers, after the backfill above so it is not logged.
create trigger audit after insert or update or delete on public.companies for each row execute function public.audit_row('id');
create trigger audit after insert or update or delete on public.customers for each row execute function public.audit_row('id');
create trigger audit after insert or update or delete on public.customer_companies for each row execute function public.audit_row('customer_id');
create trigger audit after insert or update or delete on public.bills for each row execute function public.audit_row('reference');
create trigger audit after insert or update or delete on public.payments for each row execute function public.audit_row('reference');
create trigger audit after insert or update or delete on public.allocations for each row execute function public.audit_row('payment_reference');
create trigger audit after insert or update or delete on public.cheques for each row execute function public.audit_row('payment_reference');
create trigger audit after insert or update or delete on public.banks for each row execute function public.audit_row('id');
create trigger audit after insert or update or delete on public.app_settings for each row execute function public.audit_row('key');

-- ---------------------------------------------------------------------------------------------
-- Balances (BR-1): allocations from a bounced cheque or a reversed payment are not active.
-- ---------------------------------------------------------------------------------------------
create or replace function public.bill_balance(bill_reference text)
returns integer language sql stable security definer set search_path = ''
as $$
  select b.amount - coalesce((
    select sum(a.amount) from public.allocations a
    join public.payments p on p.reference = a.payment_reference
    where a.bill_reference = b.reference and p.state <> 'bounced' and p.reversed_at is null
  ), 0)::integer
  from public.bills b where b.reference = bill_balance.bill_reference
$$;
revoke all on function public.bill_balance(text) from public, anon, authenticated;

-- FR-34: what a shop has paid a company beyond its bills, from payments that are still active.
create function public.shop_credit(customer_id integer, company_id integer)
returns integer language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(p.amount - coalesce((
    select sum(a.amount) from public.allocations a where a.payment_reference = p.reference), 0)), 0)::integer
  from public.payments p
  where p.customer_id = shop_credit.customer_id and p.company_id = shop_credit.company_id
    and p.amount is not null and p.state <> 'bounced' and p.reversed_at is null
$$;

-- BR-2: applies what is left of one payment to the shop's open bills with that company,
-- oldest bill first. Null bill_references means every open bill. Returns the amount applied.
-- The caller locks the bills first.
create function public.allocate_payment(payment_reference text, bill_references text[])
returns integer language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  pay public.payments%rowtype;
  remaining integer;
  bill record;
  applied integer;
  total integer := 0;
begin
  select * into pay from public.payments where reference = allocate_payment.payment_reference;
  remaining := pay.amount - coalesce((select sum(amount) from public.allocations
    where payment_reference = pay.reference), 0);
  for bill in
    select b.reference, public.bill_balance(b.reference) as balance
    from public.bills b
    where b.customer_id = pay.customer_id and b.company_id = pay.company_id
      and (allocate_payment.bill_references is null or b.reference = any(allocate_payment.bill_references))
    order by coalesce(b.bill_date, b.due_date), b.reference collate "C"
  loop
    exit when remaining <= 0;
    applied := least(remaining, bill.balance);
    if applied > 0 then
      insert into public.allocations (bill_reference, payment_reference, amount)
        values (bill.reference, pay.reference, applied)
        on conflict (bill_reference, payment_reference) do update
          set amount = public.allocations.amount + excluded.amount, updated_at = now(), updated_by = auth.uid();
      remaining := remaining - applied;
      total := total + applied;
    end if;
  end loop;
  return total;
end;
$$;
revoke all on function public.shop_credit(integer, integer), public.allocate_payment(text, text[])
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- FR-18 to FR-22, FR-34, BR-2, BR-7, NFR-5: record a cash or cheque payment in one transaction.
-- Applied oldest first to the ticked bills; anything left is kept as shop credit.
-- Retrying with the same request key and details returns the same receipt.
-- ---------------------------------------------------------------------------------------------
create function public.record_payment(
  request_key uuid, customer_id integer, company_id integer, bill_references text[],
  amount_minor integer, payment_date date, method text,
  cheque_no text default null, bank_id integer default null, branch text default null,
  cheque_date date default null, redeposit_of text default null
)
returns text language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := auth.uid();
  refs text[];
  digits text := regexp_replace(coalesce(record_payment.cheque_no, ''), '\s', '', 'g');
  clean_branch text := nullif(btrim(coalesce(record_payment.branch, '')), '');
  payload jsonb;
  existing public.payments%rowtype;
  needed integer;
  sequence_value text;
  receipt text;
begin
  if not exists (select 1 from public.staff where user_id = actor) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  if record_payment.request_key is null or record_payment.method is null
    or record_payment.method not in ('cash', 'cheque')
    or record_payment.amount_minor is null or record_payment.amount_minor <= 0
    or record_payment.payment_date is null or not isfinite(record_payment.payment_date)
    or record_payment.payment_date > (now() at time zone 'Asia/Colombo')::date
    or coalesce(cardinality(record_payment.bill_references), 0) = 0 then
    raise exception 'Check the amount, the date received and the ticked bills' using errcode = '22023';
  end if;
  select array_agg(distinct ref order by ref) into refs
    from unnest(record_payment.bill_references) as selected(ref) where ref is not null;
  if cardinality(refs) is distinct from cardinality(record_payment.bill_references) then
    raise exception 'Invalid bill selection' using errcode = '22023';
  end if;

  payload := jsonb_build_array(record_payment.customer_id, record_payment.company_id, refs,
    record_payment.amount_minor, record_payment.payment_date, record_payment.method, digits,
    record_payment.bank_id, clean_branch, record_payment.cheque_date, record_payment.redeposit_of);
  perform pg_advisory_xact_lock(1807281, hashtext(record_payment.request_key::text));
  select * into existing from public.payments where request_id = record_payment.request_key;
  if found then
    if existing.recorded_by is distinct from actor or existing.request_payload is distinct from payload then
      raise exception 'Payment request conflicts with an earlier submission' using errcode = '22023';
    end if;
    return existing.reference;
  end if;

  if not exists (select 1 from public.customer_companies cc join public.companies s on s.id = cc.company_id
      where cc.customer_id = record_payment.customer_id and cc.company_id = record_payment.company_id
        and cc.active and s.active) then
    raise exception 'That shop does not deal with the selected company' using errcode = '22023';
  end if;

  -- Lock in a consistent order before reading balances so concurrent payments cannot over-allocate.
  perform 1 from public.bills where reference = any(refs) order by reference for update;
  if (select count(*) from public.bills b where b.reference = any(refs)
      and b.customer_id = record_payment.customer_id and b.company_id = record_payment.company_id) <> cardinality(refs) then
    raise exception 'Ticked bills must belong to this shop and company' using errcode = '22023';
  end if;
  if not exists (select 1 from public.bills b where b.reference = any(refs) and public.bill_balance(b.reference) > 0) then
    raise exception 'The ticked bills have no balance left' using errcode = 'P0001';
  end if;

  if record_payment.method = 'cheque' then
    select (value #>> '{}')::integer into needed from public.app_settings where key = 'cheque_number_length';
    needed := coalesce(needed, 6);
    if digits !~ ('^[0-9]{' || needed || '}$') then
      raise exception 'Cheque number must be % digits', needed using errcode = '22023';
    end if;
    if record_payment.cheque_date is null or not isfinite(record_payment.cheque_date) then
      raise exception 'Enter the cheque date' using errcode = '22023';
    end if;
    if not exists (select 1 from public.banks where id = record_payment.bank_id and active) then
      raise exception 'Choose a bank from the list' using errcode = '22023';
    end if;
    if record_payment.redeposit_of is not null and not exists (
        select 1 from public.cheques c join public.payments p on p.reference = c.payment_reference
        where c.payment_reference = record_payment.redeposit_of and p.state = 'bounced'
          and p.customer_id = record_payment.customer_id) then
      raise exception 'Only a returned cheque from this shop can be re-deposited' using errcode = '22023';
    end if;
  elsif digits <> '' or record_payment.bank_id is not null or clean_branch is not null
    or record_payment.cheque_date is not null or record_payment.redeposit_of is not null then
    raise exception 'A cash payment has no cheque details' using errcode = '22023';
  end if;

  sequence_value := nextval('public.receipt_number')::text;
  receipt := 'RC-' || lpad(sequence_value, greatest(6, length(sequence_value)), '0');
  insert into public.payments (reference, state, customer_id, company_id, amount, received_on,
      recorded_at, recorded_by, request_id, request_payload)
    values (receipt, case when record_payment.method = 'cash' then 'cash' else 'in_hand' end,
      record_payment.customer_id, record_payment.company_id, record_payment.amount_minor, record_payment.payment_date,
      now(), actor, record_payment.request_key, payload);
  if record_payment.method = 'cheque' then
    insert into public.cheques (payment_reference, cheque_no, bank_id, branch, cheque_date, redeposit_of)
      values (receipt, digits, record_payment.bank_id, clean_branch, record_payment.cheque_date, record_payment.redeposit_of);
    insert into public.cheque_events (payment_reference, from_state, to_state, on_date)
      values (receipt, null, 'in_hand', record_payment.payment_date);
  end if;
  perform public.allocate_payment(receipt, refs);
  return receipt;
end;
$$;

-- FR-34: apply the shop's credit with a company to its open bills, oldest credit and oldest bill first.
create function public.apply_shop_credit(customer_id integer, company_id integer)
returns integer language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  pay record;
  total integer := 0;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  perform 1 from public.bills where customer_id = apply_shop_credit.customer_id
    and company_id = apply_shop_credit.company_id order by reference for update;
  perform 1 from public.payments where customer_id = apply_shop_credit.customer_id
    and company_id = apply_shop_credit.company_id order by reference for update;
  for pay in
    select p.reference from public.payments p
    where p.customer_id = apply_shop_credit.customer_id and p.company_id = apply_shop_credit.company_id
      and p.amount is not null and p.state <> 'bounced' and p.reversed_at is null
      and p.amount > coalesce((select sum(a.amount) from public.allocations a where a.payment_reference = p.reference), 0)
    order by coalesce(p.received_on, p.created_at::date), p.reference
  loop
    total := total + public.allocate_payment(pay.reference, null);
  end loop;
  if total = 0 then
    raise exception 'There is no shop credit or no open bill to apply it to' using errcode = '55000';
  end if;
  return total;
end;
$$;

-- FR-35, BR-6: the owner reverses a payment with a reason. It stays visible; its bills reopen.
create function public.reverse_payment(payment_reference text, reason text)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  pay public.payments%rowtype;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can reverse a payment' using errcode = '42501';
  end if;
  if coalesce(btrim(reverse_payment.reason), '') = '' then
    raise exception 'Give a reason for the reversal' using errcode = '22023';
  end if;
  select * into pay from public.payments where reference = reverse_payment.payment_reference for update;
  if not found then
    raise exception 'Payment not found' using errcode = '22023';
  end if;
  if pay.reversed_at is not null then
    raise exception 'This payment is already reversed' using errcode = '55000';
  end if;
  perform set_config('credit_book.action', 'reverse', true);
  perform set_config('credit_book.reason', btrim(reverse_payment.reason), true);
  update public.payments set reversed_at = now(), reversed_by = auth.uid(), reversal_reason = btrim(reverse_payment.reason),
    updated_at = now(), updated_by = auth.uid()
    where reference = pay.reference;
end;
$$;

-- FR-25, FR-26, BR-3: In hand -> Deposited (not before the cheque date) -> Cleared or Bounced (with a reason).
create function public.set_cheque_status(payment_reference text, to_state text, reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  pay public.payments%rowtype;
  chq public.cheques%rowtype;
  today date := (now() at time zone 'Asia/Colombo')::date;
  clean_reason text := nullif(btrim(coalesce(set_cheque_status.reason, '')), '');
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  select * into pay from public.payments where reference = set_cheque_status.payment_reference for update;
  select * into chq from public.cheques where payment_reference = set_cheque_status.payment_reference for update;
  if pay.reference is null or chq.payment_reference is null then
    raise exception 'Cheque not found' using errcode = '22023';
  end if;
  if pay.reversed_at is not null then
    raise exception 'This payment was reversed' using errcode = '55000';
  end if;

  perform set_config('credit_book.action', 'cheque ' || set_cheque_status.to_state, true);
  perform set_config('credit_book.reason', coalesce(clean_reason, ''), true);
  if pay.state = 'in_hand' and set_cheque_status.to_state = 'deposited' then
    if today < chq.cheque_date then
      raise exception 'This cheque is dated %. It cannot be deposited before then', to_char(chq.cheque_date, 'DD Mon YYYY')
        using errcode = '55000';
    end if;
    update public.cheques set deposited_on = today, deposited_by = auth.uid(), updated_at = now(), updated_by = auth.uid()
      where payment_reference = pay.reference;
  elsif pay.state = 'deposited' and set_cheque_status.to_state = 'cleared' then
    update public.cheques set cleared_on = today, cleared_by = auth.uid(), updated_at = now(), updated_by = auth.uid()
      where payment_reference = pay.reference;
  elsif pay.state = 'deposited' and set_cheque_status.to_state = 'bounced' then
    if clean_reason is null then
      raise exception 'Give the reason the bank returned the cheque' using errcode = '22023';
    end if;
    update public.cheques set bounced_on = today, bounced_by = auth.uid(), bounce_reason = clean_reason,
      updated_at = now(), updated_by = auth.uid()
      where payment_reference = pay.reference;
  else
    raise exception 'This cheque is % and cannot be marked %', replace(pay.state, '_', ' '), coalesce(set_cheque_status.to_state, 'that')
      using errcode = '55000';
  end if;
  update public.payments set state = set_cheque_status.to_state, updated_at = now(), updated_by = auth.uid()
    where reference = pay.reference;
  insert into public.cheque_events (payment_reference, from_state, to_state, on_date, reason)
    values (pay.reference, pay.state, set_cheque_status.to_state, today, clean_reason);
end;
$$;

-- FR-37: the owner undoes the last status change with a reason. Undoing a bounce makes the
-- allocations active again, so the bills must still have room for them.
create function public.undo_cheque_status(payment_reference text, reason text)
returns text language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  pay public.payments%rowtype;
  undone public.cheque_events%rowtype;
  redeposit text;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can undo a cheque status' using errcode = '42501';
  end if;
  if coalesce(btrim(undo_cheque_status.reason), '') = '' then
    raise exception 'Give a reason for the undo' using errcode = '22023';
  end if;
  select * into pay from public.payments where reference = undo_cheque_status.payment_reference for update;
  perform 1 from public.cheques where payment_reference = undo_cheque_status.payment_reference for update;
  if pay.reference is null or pay.state = 'cash' then
    raise exception 'Cheque not found' using errcode = '22023';
  end if;
  if pay.reversed_at is not null then
    raise exception 'This payment was reversed' using errcode = '55000';
  end if;
  select * into undone from public.cheque_events e
    where e.payment_reference = pay.reference and e.from_state is not null and e.undoes is null
      and not exists (select 1 from public.cheque_events u where u.undoes = e.id)
    order by e.id desc limit 1;
  if not found or undone.to_state <> pay.state then
    raise exception 'There is no status change to undo' using errcode = '55000';
  end if;

  if pay.state = 'bounced' then
    select c.payment_reference into redeposit from public.cheques c
      join public.payments p on p.reference = c.payment_reference
      where c.redeposit_of = pay.reference and p.reversed_at is null limit 1;
    if redeposit is not null then
      raise exception 'This cheque was re-deposited as %. Reverse that payment first', redeposit using errcode = '55000';
    end if;
    perform 1 from public.bills b where b.reference in (
      select a.bill_reference from public.allocations a where a.payment_reference = pay.reference)
      order by b.reference for update;
    if exists (select 1 from public.allocations a where a.payment_reference = pay.reference
        and public.bill_balance(a.bill_reference) < a.amount) then
      raise exception 'Other payments have since paid these bills. Reverse those payments first' using errcode = '55000';
    end if;
  end if;

  perform set_config('credit_book.action', 'undo cheque ' || pay.state, true);
  perform set_config('credit_book.reason', btrim(undo_cheque_status.reason), true);
  update public.cheques set
    deposited_on = case when pay.state = 'deposited' then null else deposited_on end,
    deposited_by = case when pay.state = 'deposited' then null else deposited_by end,
    cleared_on = case when pay.state = 'cleared' then null else cleared_on end,
    cleared_by = case when pay.state = 'cleared' then null else cleared_by end,
    bounced_on = case when pay.state = 'bounced' then null else bounced_on end,
    bounced_by = case when pay.state = 'bounced' then null else bounced_by end,
    bounce_reason = case when pay.state = 'bounced' then null else bounce_reason end,
    updated_at = now(), updated_by = auth.uid()
    where payment_reference = pay.reference;
  update public.payments set state = undone.from_state, updated_at = now(), updated_by = auth.uid()
    where reference = pay.reference;
  insert into public.cheque_events (payment_reference, from_state, to_state, on_date, reason, undoes)
    values (pay.reference, pay.state, undone.from_state, (now() at time zone 'Asia/Colombo')::date,
      btrim(undo_cheque_status.reason), undone.id);
  return undone.from_state;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Settings > Banks, owner only. Banks are never deleted; an inactive bank is hidden from the form.
-- ---------------------------------------------------------------------------------------------
create function public.credit_book_banks()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage banks' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'active', k.active,
      'cheques', (select count(*) from public.cheques c where c.bank_id = k.id)) order by lower(k.name)), '[]')
    from public.banks k);
end;
$$;

create function public.add_bank(name text)
returns integer language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  clean text := btrim(coalesce(add_bank.name, ''));
  new_id integer;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage banks' using errcode = '42501';
  end if;
  if clean = '' then
    raise exception 'Enter the bank name' using errcode = '22023';
  end if;
  if exists (select 1 from public.banks where lower(name) = lower(clean)) then
    raise exception 'A bank named % already exists', clean using errcode = '23505';
  end if;
  insert into public.banks (name) values (clean) returning id into new_id;
  return new_id;
end;
$$;

create function public.update_bank(bank_id integer, name text)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  clean text := btrim(coalesce(update_bank.name, ''));
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage banks' using errcode = '42501';
  end if;
  if clean = '' then
    raise exception 'Enter the bank name' using errcode = '22023';
  end if;
  if exists (select 1 from public.banks where lower(name) = lower(clean) and id <> update_bank.bank_id) then
    raise exception 'A bank named % already exists', clean using errcode = '23505';
  end if;
  update public.banks set name = clean, updated_at = now(), updated_by = auth.uid() where id = update_bank.bank_id;
  if not found then
    raise exception 'Bank not found' using errcode = '22023';
  end if;
end;
$$;

create function public.set_bank_active(bank_id integer, active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage banks' using errcode = '42501';
  end if;
  if set_bank_active.active is null then
    raise exception 'Choose active or inactive' using errcode = '22023';
  end if;
  update public.banks set active = set_bank_active.active, updated_at = now(), updated_by = auth.uid()
    where id = set_bank_active.bank_id;
  if not found then
    raise exception 'Bank not found' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Earlier functions brought up to date.
-- ---------------------------------------------------------------------------------------------

-- Catalog: plus the active banks and the cheque number length (BR-7).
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
    'banks', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)), '[]')
      from public.banks where active),
    'chequeNumberLength', coalesce((select (value #>> '{}')::integer from public.app_settings
      where key = 'cheque_number_length'), 6),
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

-- Dashboard: plus every payment with its cheque, reversal and allocations. The allocations
-- list keeps its shape but leaves out reversed payments, which no longer count.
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
        'billReference', a.bill_reference, 'amount', a.amount, 'state', p.state,
        'paymentReference', p.reference, 'receivedOn', p.received_on
      ) order by p.reference, a.bill_reference), '[]'::jsonb)
      from public.allocations a join public.payments p on p.reference = a.payment_reference
      where p.reversed_at is null
    ),
    'payments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'reference', p.reference, 'customerId', p.customer_id, 'company', s.name, 'method', p.method,
        'amount', coalesce(p.amount, (select sum(a.amount) from public.allocations a where a.payment_reference = p.reference)),
        'receivedOn', p.received_on, 'state', p.state,
        'reversed', case when p.reversed_at is null then null else jsonb_build_object(
          'on', (p.reversed_at at time zone 'Asia/Colombo')::date, 'reason', p.reversal_reason) end,
        'cheque', case when c.payment_reference is null then null else jsonb_build_object(
          'no', c.cheque_no, 'bank', k.name, 'branch', c.branch, 'date', c.cheque_date,
          'depositedOn', c.deposited_on, 'clearedOn', c.cleared_on, 'bouncedOn', c.bounced_on,
          'bounceReason', c.bounce_reason, 'redepositOf', c.redeposit_of) end,
        'allocations', coalesce((select jsonb_agg(jsonb_build_object('bill', a.bill_reference, 'amount', a.amount)
          order by a.bill_reference) from public.allocations a where a.payment_reference = p.reference), '[]'::jsonb)
      ) order by p.reference), '[]'::jsonb)
      from public.payments p
      left join public.companies s on s.id = p.company_id
      left join public.cheques c on c.payment_reference = p.reference
      left join public.banks k on k.id = c.bank_id
    )
  );
end;
$$;

-- The older cash-only function stays for existing callers (the app now uses record_payment).
-- It now also stores the shop, company and amount, and ignores reversed payments in balances.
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
  insert into public.payments (reference, state, customer_id, company_id, amount, received_on, recorded_at, recorded_by, request_id, request_payload)
    select receipt, 'cash', min(b.customer_id), min(b.company_id), amount_minor, payment_date, now(), actor, request_key, payload
    from public.bills b where b.reference = any(references_sorted);

  for bill in
    select b.reference, public.bill_balance(b.reference) as balance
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

revoke all on function
  public.record_payment(uuid, integer, integer, text[], integer, date, text, text, integer, text, date, text),
  public.apply_shop_credit(integer, integer),
  public.reverse_payment(text, text),
  public.set_cheque_status(text, text, text),
  public.undo_cheque_status(text, text),
  public.credit_book_banks(),
  public.add_bank(text),
  public.update_bank(integer, text),
  public.set_bank_active(integer, boolean)
  from public, anon, authenticated;
grant execute on function
  public.record_payment(uuid, integer, integer, text[], integer, date, text, text, integer, text, date, text),
  public.apply_shop_credit(integer, integer),
  public.reverse_payment(text, text),
  public.set_cheque_status(text, text, text),
  public.undo_cheque_status(text, text),
  public.credit_book_banks(),
  public.add_bank(text),
  public.update_bank(integer, text),
  public.set_bank_active(integer, boolean)
  to authenticated;

commit;
