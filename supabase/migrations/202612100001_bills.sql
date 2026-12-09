begin;

-- Step 5: bill corrections, cancellation and credit notes (FR-15 to FR-17, FR-33, BR-1, BR-5, BR-6, NFR-1).
-- No data is added.

alter table public.bills
  add column cancelled_at timestamptz,
  add column cancelled_by uuid,
  add column cancel_reason text,
  add column created_at timestamptz not null default now(),
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid,
  add constraint bill_cancel_reason check ((cancelled_at is null) = (cancel_reason is null));

-- FR-33: a credit note reduces one bill for returns or discounts. Never deleted; cancelled with a reason.
create sequence public.credit_note_number;
revoke all on sequence public.credit_note_number from public, anon, authenticated;

create table public.credit_notes (
  reference text primary key check (btrim(reference) <> ''),
  bill_reference text not null references public.bills(reference),
  amount integer not null check (amount > 0),
  reason text not null check (btrim(reason) <> ''),
  issued_on date not null,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint credit_note_cancel_reason check ((cancelled_at is null) = (cancel_reason is null))
);
alter table public.credit_notes enable row level security;
revoke all on public.credit_notes from public, anon, authenticated;
create trigger audit after insert or update or delete on public.credit_notes for each row execute function public.audit_row('reference');

-- NFR-1: indexes for the bill lists, statements and balances.
create index credit_note_bill on public.credit_notes (bill_reference);
create index bill_customer_company on public.bills (customer_id, company_id, bill_date);
create index bill_date on public.bills (bill_date desc, reference);
create index bill_due_date on public.bills (due_date);
-- The dashboard reads bill corrections from the audit log.
create index audit_log_bill_corrections on public.audit_log (id) where entity = 'bills' and action = 'correct';

-- BR-1: balance = amount − active allocations − active credit notes; a cancelled bill owes nothing.
create or replace function public.bill_balance(bill_reference text)
returns integer language sql stable security definer set search_path = ''
as $$
  select case when b.cancelled_at is not null then 0 else b.amount - coalesce((
    select sum(a.amount) from public.allocations a
    join public.payments p on p.reference = a.payment_reference
    where a.bill_reference = b.reference and p.state <> 'bounced' and p.reversed_at is null
  ), 0) - coalesce((
    select sum(n.amount) from public.credit_notes n
    where n.bill_reference = b.reference and n.cancelled_at is null
  ), 0) end::integer
  from public.bills b where b.reference = bill_balance.bill_reference
$$;
revoke all on function public.bill_balance(text) from public, anon, authenticated;

-- NFR-1: Settings > Companies counted open bills one bill at a time (5.7 s with 100,000 bills).
-- Same result, worked out in one pass with the BR-1 balance rule.
create or replace function public.credit_book_companies()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can manage companies' using errcode = '42501';
  end if;
  return (
    with paid as (
      select a.bill_reference, sum(a.amount) as amount from public.allocations a
      join public.payments p on p.reference = a.payment_reference
      where p.state <> 'bounced' and p.reversed_at is null
      group by a.bill_reference
    ), credited as (
      select n.bill_reference, sum(n.amount) as amount from public.credit_notes n
      where n.cancelled_at is null group by n.bill_reference
    ), open_bills as (
      select b.company_id, count(*) as bills from public.bills b
      left join paid on paid.bill_reference = b.reference
      left join credited on credited.bill_reference = b.reference
      where b.cancelled_at is null and b.amount - coalesce(paid.amount, 0) - coalesce(credited.amount, 0) > 0
      group by b.company_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'billPrefix', s.bill_prefix, 'sortOrder', s.sort_order, 'active', s.active,
      'shops', (select count(*) from public.customer_companies cc where cc.company_id = s.id and cc.active),
      'openBills', coalesce(o.bills, 0)
    ) order by s.active desc, s.sort_order nulls last, s.name), '[]')
    from public.companies s left join open_bills o on o.company_id = s.id
  );
end;
$$;

-- FR-17, BR-5, BR-6: the owner corrects a bill with a reason. The amount cannot drop below what
-- payments and credit notes already cover. The audit log keeps the before and after values.
create function public.correct_bill(
  bill_reference text, bill_no text, bill_date date, amount_minor integer, credit_period integer, reason text
)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  bill public.bills%rowtype;
  covered integer;
  clean_no text := btrim(coalesce(correct_bill.bill_no, ''));
  other text;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can correct a bill' using errcode = '42501';
  end if;
  if coalesce(btrim(correct_bill.reason), '') = '' then
    raise exception 'Give a reason for the correction' using errcode = '22023';
  end if;
  select * into bill from public.bills where reference = correct_bill.bill_reference for update;
  if not found then
    raise exception 'Bill not found' using errcode = '22023';
  end if;
  if bill.cancelled_at is not null then
    raise exception 'This bill is cancelled' using errcode = '55000';
  end if;
  if clean_no = '' or correct_bill.bill_date is null or not isfinite(correct_bill.bill_date)
    or correct_bill.bill_date > (now() at time zone 'Asia/Colombo')::date
    or correct_bill.amount_minor is null or correct_bill.amount_minor <= 0
    or correct_bill.credit_period is null or correct_bill.credit_period not between 0 and 3650 then
    raise exception 'Check the printed bill number, bill date, amount and credit period' using errcode = '22023';
  end if;
  select reference into other from public.bills
    where company_id = bill.company_id and bill_no = clean_no and reference <> bill.reference;
  if other is not null then
    raise exception 'Printed bill number already exists (%). Check the printed bill', other using errcode = '23505';
  end if;
  covered := bill.amount - public.bill_balance(bill.reference);
  if correct_bill.amount_minor < covered then
    raise exception 'The amount cannot be less than the Rs % already paid or credited', to_char(covered / 100.0, 'FM999,999,990.00')
      using errcode = '55000';
  end if;
  if clean_no = bill.bill_no and correct_bill.bill_date = coalesce(bill.bill_date, bill.due_date)
    and correct_bill.amount_minor = bill.amount and correct_bill.credit_period = coalesce(bill.credit_period_days, bill.due_date - coalesce(bill.bill_date, bill.due_date)) then
    raise exception 'Nothing was changed' using errcode = '22023';
  end if;

  perform set_config('credit_book.action', 'correct', true);
  perform set_config('credit_book.reason', btrim(correct_bill.reason), true);
  update public.bills set bill_no = clean_no, bill_date = correct_bill.bill_date,
    due_date = correct_bill.bill_date + correct_bill.credit_period, amount = correct_bill.amount_minor,
    credit_period_days = correct_bill.credit_period, updated_at = now(), updated_by = auth.uid()
    where reference = bill.reference;
end;
$$;

-- FR-17, BR-6: the owner cancels a bill with a reason, once no payment or credit note counts against it.
create function public.cancel_bill(bill_reference text, reason text)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  bill public.bills%rowtype;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can cancel a bill' using errcode = '42501';
  end if;
  if coalesce(btrim(cancel_bill.reason), '') = '' then
    raise exception 'Give a reason for cancelling' using errcode = '22023';
  end if;
  select * into bill from public.bills where reference = cancel_bill.bill_reference for update;
  if not found then
    raise exception 'Bill not found' using errcode = '22023';
  end if;
  if bill.cancelled_at is not null then
    raise exception 'This bill is already cancelled' using errcode = '55000';
  end if;
  if exists (select 1 from public.allocations a join public.payments p on p.reference = a.payment_reference
      where a.bill_reference = bill.reference and p.state <> 'bounced' and p.reversed_at is null) then
    raise exception 'This bill has payments. Reverse them first' using errcode = '55000';
  end if;
  if exists (select 1 from public.credit_notes where bill_reference = bill.reference and cancelled_at is null) then
    raise exception 'This bill has credit notes. Cancel them first' using errcode = '55000';
  end if;
  perform set_config('credit_book.action', 'cancel', true);
  perform set_config('credit_book.reason', btrim(cancel_bill.reason), true);
  update public.bills set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(cancel_bill.reason),
    updated_at = now(), updated_by = auth.uid()
    where reference = bill.reference;
end;
$$;

-- FR-33: owner or clerk issues a credit note, up to the bill's balance.
create function public.add_credit_note(bill_reference text, amount_minor integer, reason text, issued_on date default null)
returns text language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  bill public.bills%rowtype;
  on_day date := coalesce(add_credit_note.issued_on, (now() at time zone 'Asia/Colombo')::date);
  balance integer;
  sequence_value text;
  note text;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  if coalesce(btrim(add_credit_note.reason), '') = '' or add_credit_note.amount_minor is null or add_credit_note.amount_minor <= 0
    or not isfinite(on_day) or on_day > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Check the amount, reason and date' using errcode = '22023';
  end if;
  select * into bill from public.bills where reference = add_credit_note.bill_reference for update;
  if not found then
    raise exception 'Bill not found' using errcode = '22023';
  end if;
  if bill.cancelled_at is not null then
    raise exception 'This bill is cancelled' using errcode = '55000';
  end if;
  if on_day < coalesce(bill.bill_date, bill.due_date) then
    raise exception 'A credit note cannot be dated before its bill' using errcode = '22023';
  end if;
  balance := public.bill_balance(bill.reference);
  if add_credit_note.amount_minor > balance then
    raise exception 'A credit note cannot be more than the bill balance of Rs %', to_char(balance / 100.0, 'FM999,999,990.00')
      using errcode = '55000';
  end if;
  sequence_value := nextval('public.credit_note_number')::text;
  note := 'CN-' || lpad(sequence_value, greatest(6, length(sequence_value)), '0');
  insert into public.credit_notes (reference, bill_reference, amount, reason, issued_on)
    values (note, bill.reference, add_credit_note.amount_minor, btrim(add_credit_note.reason), on_day);
  return note;
end;
$$;

-- BR-6: the owner cancels a credit note with a reason; the bill's balance goes back up.
create function public.cancel_credit_note(credit_note text, reason text)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  note public.credit_notes%rowtype;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can cancel a credit note' using errcode = '42501';
  end if;
  if coalesce(btrim(cancel_credit_note.reason), '') = '' then
    raise exception 'Give a reason for cancelling' using errcode = '22023';
  end if;
  select * into note from public.credit_notes where reference = cancel_credit_note.credit_note for update;
  if not found then
    raise exception 'Credit note not found' using errcode = '22023';
  end if;
  if note.cancelled_at is not null then
    raise exception 'This credit note is already cancelled' using errcode = '55000';
  end if;
  perform set_config('credit_book.action', 'cancel', true);
  perform set_config('credit_book.reason', btrim(cancel_credit_note.reason), true);
  update public.credit_notes set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(cancel_credit_note.reason)
    where reference = note.reference;
end;
$$;

-- Dashboard: bills now say when and why they were cancelled; plus credit notes, and bill
-- corrections read from the audit log (FR-16: the bill page shows its full history).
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
        'billDate', coalesce(bill_date, due_date), 'dueDate', due_date, 'amount', amount,
        'cancelled', case when cancelled_at is null then null else jsonb_build_object(
          'on', (cancelled_at at time zone 'Asia/Colombo')::date, 'reason', cancel_reason) end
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
    ),
    'creditNotes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'reference', n.reference, 'bill', n.bill_reference, 'amount', n.amount, 'reason', n.reason, 'issuedOn', n.issued_on,
        'cancelled', case when n.cancelled_at is null then null else jsonb_build_object(
          'on', (n.cancelled_at at time zone 'Asia/Colombo')::date, 'reason', n.cancel_reason) end
      ) order by n.reference), '[]'::jsonb)
      from public.credit_notes n
    ),
    'corrections', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'bill', l.entity_id, 'on', (l.at at time zone 'Asia/Colombo')::date, 'reason', l.reason,
        'before', jsonb_build_object('billNo', l.before ->> 'bill_no', 'billDate', l.before ->> 'bill_date',
          'amount', (l.before ->> 'amount')::integer, 'creditPeriod', (l.before ->> 'credit_period_days')::integer),
        'after', jsonb_build_object('billNo', l.after ->> 'bill_no', 'billDate', l.after ->> 'bill_date',
          'amount', (l.after ->> 'amount')::integer, 'creditPeriod', (l.after ->> 'credit_period_days')::integer)
      ) order by l.id), '[]'::jsonb)
      from public.audit_log l where l.entity = 'bills' and l.action = 'correct'
    )
  );
end;
$$;

revoke all on function
  public.correct_bill(text, text, date, integer, integer, text),
  public.cancel_bill(text, text),
  public.add_credit_note(text, integer, text, date),
  public.cancel_credit_note(text, text)
  from public, anon, authenticated;
grant execute on function
  public.correct_bill(text, text, date, integer, integer, text),
  public.cancel_bill(text, text),
  public.add_credit_note(text, integer, text, date),
  public.cancel_credit_note(text, text)
  to authenticated;

commit;
