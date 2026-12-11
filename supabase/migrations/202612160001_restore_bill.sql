-- Restore a bill cancelled by mistake (owner only, with a reason). Nothing is deleted or rewritten:
-- the restore is an audit_log row (action 'restore') whose "before" keeps the cancel it undid, the same
-- way bill corrections are kept. So the bill page and the shop statement still show the cancel, then
-- the restore, and balances for any past date stay as they were. The bill keeps its printed number,
-- which is why restoring is the fix (that number stays taken while the bill is cancelled).
begin;

create index audit_log_bill_restores on public.audit_log (id) where entity = 'bills' and action = 'restore';

create function public.restore_bill(bill_reference text, reason text)
returns void language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  bill public.bills%rowtype;
  company text;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can restore a bill' using errcode = '42501';
  end if;
  if coalesce(btrim(restore_bill.reason), '') = '' then
    raise exception 'Give a reason for restoring' using errcode = '22023';
  end if;
  select * into bill from public.bills where reference = restore_bill.bill_reference for update;
  if not found then
    raise exception 'Bill not found' using errcode = '22023';
  end if;
  if bill.cancelled_at is null then
    raise exception 'This bill is not cancelled' using errcode = '55000';
  end if;
  select s.name into company from public.companies s where s.id = bill.company_id and s.active;
  if company is null then
    raise exception 'The bill''s company is no longer active. Make it active again in Settings first' using errcode = '55000';
  end if;
  if bill.customer_id is not null and not exists (select 1 from public.customer_companies cc
      where cc.customer_id = bill.customer_id and cc.company_id = bill.company_id and cc.active) then
    raise exception 'The shop no longer deals with %. Add the company to the shop first', company using errcode = '55000';
  end if;
  perform set_config('credit_book.action', 'restore', true);
  perform set_config('credit_book.reason', btrim(restore_bill.reason), true);
  update public.bills set cancelled_at = null, cancelled_by = null, cancel_reason = null,
    updated_at = now(), updated_by = auth.uid()
    where reference = bill.reference;
end;
$$;

-- Every restore of these bills (null: of every bill), oldest first, with the cancel it undid.
create function public.bill_restorations_json(bill_references text[])
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'bill', l.entity_id, 'on', (l.at at time zone 'Asia/Colombo')::date, 'reason', l.reason,
    'cancelledOn', ((l.before ->> 'cancelled_at')::timestamptz at time zone 'Asia/Colombo')::date,
    'cancelReason', l.before ->> 'cancel_reason', 'amount', (l.before ->> 'amount')::integer
  ) order by l.id), '[]'::jsonb)
  from public.audit_log l
  where l.entity = 'bills' and l.action = 'restore' and (bill_references is null or l.entity_id = any(bill_references))
$$;

-- One bill or one shop (credit_book_bill, credit_book_customer): now with its restores.
create or replace function public.bill_slice_json(bill_references text[], payment_references text[])
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'bills', public.bill_rows_json(bill_references),
    'allocations', '[]'::jsonb,
    'payments', public.payments_json(payment_references),
    'creditNotes', (select coalesce(jsonb_agg(jsonb_build_object(
      'reference', n.reference, 'bill', n.bill_reference, 'amount', n.amount, 'reason', n.reason, 'issuedOn', n.issued_on,
      'cancelled', case when n.cancelled_at is null then null else jsonb_build_object(
        'on', (n.cancelled_at at time zone 'Asia/Colombo')::date, 'reason', n.cancel_reason) end
    ) order by n.reference), '[]'::jsonb)
      from public.credit_notes n where n.bill_reference = any(bill_references)),
    'corrections', (select coalesce(jsonb_agg(jsonb_build_object(
      'bill', l.entity_id, 'on', (l.at at time zone 'Asia/Colombo')::date, 'reason', l.reason,
      'before', jsonb_build_object('billNo', l.before ->> 'bill_no', 'billDate', l.before ->> 'bill_date',
        'amount', (l.before ->> 'amount')::integer, 'creditPeriod', (l.before ->> 'credit_period_days')::integer),
      'after', jsonb_build_object('billNo', l.after ->> 'bill_no', 'billDate', l.after ->> 'bill_date',
        'amount', (l.after ->> 'amount')::integer, 'creditPeriod', (l.after ->> 'credit_period_days')::integer)
    ) order by l.id), '[]'::jsonb)
      from public.audit_log l where l.entity = 'bills' and l.action = 'correct' and l.entity_id = any(bill_references)),
    'restorations', public.bill_restorations_json(bill_references)
  )
$$;

-- Kept for existing callers and the tests' reference ledger: now with restores too.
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
    ),
    'restorations', public.bill_restorations_json(null)
  );
end;
$$;

-- FR-40: the statement shows a restored bill's cancel and its restore as two lines.
create or replace function public.credit_book_statement(
  shop_id integer, company_name text default '', date_from date default null, date_to date default null,
  page_size integer default 10, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with b as (
      select b.reference, coalesce(b.bill_no, b.reference) as bill_no, coalesce(b.bill_date, b.due_date) as bill_date, b.amount,
        b.cancelled_at, b.cancel_reason, s.name as company
      from public.bills b join public.companies s on s.id = b.company_id
      where b.customer_id = shop_id and (coalesce(company_name, '') = '' or s.name = company_name)
    ), r as (
      -- Each restore undid one cancel; both stay on the statement, in the order they happened.
      select b.reference, b.bill_no, b.company, row_number() over (partition by b.reference order by l.id) as k,
        (l.at at time zone 'Asia/Colombo')::date as restored_on, l.reason,
        ((l.before ->> 'cancelled_at')::timestamptz at time zone 'Asia/Colombo')::date as cancelled_on,
        l.before ->> 'cancel_reason' as cancel_reason, (l.before ->> 'amount')::integer as amount
      from public.audit_log l join b on b.reference = l.entity_id
      where l.entity = 'bills' and l.action = 'restore'
    ), p as (
      select p.reference, p.state, p.reversed_at, p.reversal_reason, p.import_batch_id is not null and p.state = 'cash' as opening,
        coalesce(p.amount, (select sum(a.amount) from public.allocations a where a.payment_reference = p.reference))::integer as amount,
        case when p.import_batch_id is not null and p.state = 'cash'
          then (select coalesce(x.bill_date, x.due_date) from public.allocations a join public.bills x on x.reference = a.bill_reference
                where a.payment_reference = p.reference order by a.bill_reference limit 1)
          else p.received_on end as on_day,
        s.name as company, c.cheque_no, k.name as bank, c.bounced_on, c.bounce_reason,
        coalesce((select jsonb_agg(coalesce(x.bill_no, x.reference) order by a.bill_reference)
          from public.allocations a join public.bills x on x.reference = a.bill_reference
          where a.payment_reference = p.reference), '[]'::jsonb) as bills
      from public.payments p
      join public.companies s on s.id = p.company_id
      left join public.cheques c on c.payment_reference = p.reference
      left join public.banks k on k.id = c.bank_id
      where p.customer_id = shop_id and (coalesce(company_name, '') = '' or s.name = company_name)
    ), lines as (
      select b.bill_date as d, 0 as step, 0 as grp, b.reference as id, 'bill' as kind, b.reference as bill, b.bill_no, b.company,
        null::text as reason, b.amount as debit, 0 as credit, b.cancelled_at is not null as struck,
        null::text as cheque_no, null::text as bank, '[]'::jsonb as bills, false as opening, false as uncleared, 0::bigint as seq
      from b
      union all
      select n.issued_on, 1, 1, n.reference, 'creditNote', b.reference, b.bill_no, b.company, n.reason, 0, n.amount, n.cancelled_at is not null,
        null, null, '[]'::jsonb, false, false, 0
      from public.credit_notes n join b on b.reference = n.bill_reference
      union all
      select (n.cancelled_at at time zone 'Asia/Colombo')::date, 2, 1, n.reference, 'noteCancelled', b.reference, b.bill_no, b.company, n.cancel_reason,
        n.amount, 0, false, null, null, '[]'::jsonb, false, false, 0
      from public.credit_notes n join b on b.reference = n.bill_reference
      where n.cancelled_at is not null
      union all
      select (b.cancelled_at at time zone 'Asia/Colombo')::date, 2, 0, b.reference, 'billCancelled', b.reference, b.bill_no, b.company, b.cancel_reason,
        0, b.amount, false, null, null, '[]'::jsonb, false, false, 1000000
      from b where b.cancelled_at is not null
      union all
      select r.cancelled_on, 2, 0, r.reference, 'billCancelled', r.reference, r.bill_no, r.company, r.cancel_reason,
        0, r.amount, false, null, null, '[]'::jsonb, false, false, 2 * r.k
      from r
      union all
      select r.restored_on, 2, 0, r.reference, 'billRestored', r.reference, r.bill_no, r.company, r.reason,
        r.amount, 0, false, null, null, '[]'::jsonb, false, false, 2 * r.k + 1
      from r
      union all
      select p.on_day, 1, 2, p.reference, 'payment', null, null, p.company, null, 0, p.amount, p.reversed_at is not null,
        p.cheque_no, p.bank, p.bills, p.opening, p.cheque_no is not null and p.reversed_at is null and p.state in ('in_hand', 'deposited'), 0
      from p
      union all
      select (p.reversed_at at time zone 'Asia/Colombo')::date, 2, 2, p.reference, 'reversal', null, null, p.company, p.reversal_reason,
        p.amount, 0, false, p.cheque_no, p.bank, '[]'::jsonb, false, false, 0
      from p where p.reversed_at is not null and p.state <> 'bounced'
      union all
      select p.bounced_on, 2, 2, p.reference, 'returned', null, null, p.company, p.bounce_reason,
        p.amount, 0, false, p.cheque_no, p.bank, '[]'::jsonb, false, false, 0
      from p where p.state = 'bounced'
    ), ordered as (
      select l.*, coalesce(l.d, '-infinity'::date) as at,
        sum(l.debit - l.credit) over w as balance, row_number() over w as n
      from lines l
      window w as (order by coalesce(l.d, '-infinity'::date), l.step, l.grp, l.id collate "C", l.seq rows unbounded preceding)
    ), shown as (
      select * from ordered o where (date_from is null or o.at >= date_from) and (date_to is null or o.at <= date_to)
    )
    select jsonb_build_object(
      'count', (select count(*) from shown),
      'opening', coalesce((select o.balance from ordered o where date_from is not null and o.at < date_from order by o.n desc limit 1), 0),
      'closing', coalesce((select o.balance from ordered o where date_to is null or o.at <= date_to order by o.n desc limit 1), 0),
      'uncleared', exists (select 1 from p where p.cheque_no is not null and p.reversed_at is null and p.state in ('in_hand', 'deposited')
        and (date_to is null or coalesce(p.on_day, '-infinity'::date) <= date_to)),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'date', x.d, 'kind', x.kind, 'id', x.id, 'bill', x.bill, 'billNo', x.bill_no, 'company', x.company, 'reason', x.reason,
          'debit', x.debit, 'credit', x.credit, 'struck', x.struck, 'balance', x.balance, 'chequeNo', x.cheque_no, 'bank', x.bank,
          'bills', x.bills, 'opening', x.opening, 'uncleared', x.uncleared) order by x.n)
        from (select * from shown order by n limit greatest(1, least(coalesce(page_size, 10), 10000)) offset greatest(0, coalesce(page_offset, 0))) x), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.restore_bill(text, text), public.bill_restorations_json(text[]) from public, anon, authenticated;
grant execute on function public.restore_bill(text, text) to authenticated;

commit;
