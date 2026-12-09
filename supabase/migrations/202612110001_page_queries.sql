-- NFR-1: each screen asks the database only for what it shows, instead of loading every bill
-- and payment (credit_book_dashboard took about 9 s and 55 MB with 100,000 bills).
-- Lists come a page at a time with balances and status worked out here; a bill page and a
-- shop page get only that bill's or that shop's records. Nothing here changes data.
begin;

-- ---------------------------------------------------------------------------------------------
-- BR-1, the same rule as bill_balance and the screen model (compute): balance = amount − active
-- allocations − active credit notes, and a cancelled bill owes nothing. Allocations from a
-- bounced cheque or a reversed payment are not active. Written once here and used by the
-- view (every bill) and bill_rows_json (a page of bills).
-- No search_path setting, so PostgreSQL can inline them; they use only built-in operators.
-- ---------------------------------------------------------------------------------------------
create function public.bill_balance_of(cancelled_at timestamptz, amount integer, paid integer, credited integer)
returns integer language sql immutable
as $$ select case when cancelled_at is not null then 0 else greatest(0, amount - paid - credited) end $$;

create function public.bill_status_of(cancelled_at timestamptz, amount integer, paid integer, credited integer, due_date date, today date)
returns text language sql immutable
as $$
  select case
    when cancelled_at is not null then 'Cancelled'
    when amount - paid - credited <= 0 then 'Paid'
    when today > due_date then 'Overdue'
    when paid + credited > 0 then 'Partly paid'
    else 'Pending'
  end
$$;
revoke all on function public.bill_balance_of(timestamptz, integer, integer, integer),
  public.bill_status_of(timestamptz, integer, integer, integer, date, date) from public, anon, authenticated;

-- Every bill with its sums, worked out in one pass (0.3 s for 100,000 bills).
create view public.bill_state as
with paid as (
  select a.bill_reference,
    coalesce(sum(a.amount) filter (where p.state <> 'bounced'), 0)::integer as paid,
    coalesce(sum(a.amount) filter (where p.state in ('cash', 'cleared')), 0)::integer as cleared,
    coalesce(sum(a.amount) filter (where p.state in ('in_hand', 'deposited')), 0)::integer as clearing,
    bool_or(p.state = 'bounced') as bounced
  from public.allocations a join public.payments p on p.reference = a.payment_reference
  where p.reversed_at is null
  group by a.bill_reference
), credited as (
  select c.bill_reference, sum(c.amount)::integer as credited from public.credit_notes c
  where c.cancelled_at is null group by c.bill_reference
), sums as (
  select b.reference, b.bill_no, b.customer_id, b.company_id, b.shop, b.company,
    coalesce(b.bill_date, b.due_date) as bill_date, b.due_date, b.amount, b.cancelled_at, b.cancel_reason,
    coalesce(p.paid, 0) as paid, coalesce(p.cleared, 0) as cleared, coalesce(p.clearing, 0) as clearing,
    coalesce(p.bounced, false) as bounced, coalesce(c.credited, 0) as credited,
    (now() at time zone 'Asia/Colombo')::date as today
  from public.bills b
  left join paid p on p.bill_reference = b.reference
  left join credited c on c.bill_reference = b.reference
)
select s.reference, s.bill_no, s.customer_id, s.company_id, s.shop, s.company, s.bill_date, s.due_date, s.amount,
  s.cancelled_at, s.cancel_reason, s.paid, s.cleared, s.clearing, s.bounced, s.credited,
  public.bill_balance_of(s.cancelled_at, s.amount, s.paid, s.credited) as balance,
  s.today - s.due_date as late,
  public.bill_status_of(s.cancelled_at, s.amount, s.paid, s.credited, s.due_date, s.today) as status
from sums s;
revoke all on public.bill_state from public, anon, authenticated;

-- The dashboard asks whether a returned cheque was presented again.
create index cheque_redeposit_of on public.cheques (redeposit_of) where redeposit_of is not null;
-- Cheque lists by state.
create index payment_state on public.payments (state) where state <> 'cash';

-- ---------------------------------------------------------------------------------------------
-- Internal helpers: rows in the order given, in the shapes the dashboard used.
-- ---------------------------------------------------------------------------------------------
-- A page of bills in the order given, with their sums. Adds up only these bills' allocations.
create function public.bill_rows_json(bill_references text[])
returns jsonb language sql stable security definer set search_path = ''
as $$
  with paid as (
    select a.bill_reference,
      coalesce(sum(a.amount) filter (where p.state <> 'bounced'), 0)::integer as paid,
      coalesce(sum(a.amount) filter (where p.state in ('cash', 'cleared')), 0)::integer as cleared,
      coalesce(sum(a.amount) filter (where p.state in ('in_hand', 'deposited')), 0)::integer as clearing,
      bool_or(p.state = 'bounced') as bounced
    from public.allocations a join public.payments p on p.reference = a.payment_reference
    where a.bill_reference = any(bill_references) and p.reversed_at is null
    group by a.bill_reference
  ), credited as (
    select c.bill_reference, sum(c.amount)::integer as credited from public.credit_notes c
    where c.bill_reference = any(bill_references) and c.cancelled_at is null group by c.bill_reference
  ), sums as (
    select u.n, b.reference, b.bill_no, b.customer_id, b.shop, b.company,
      coalesce(b.bill_date, b.due_date) as bill_date, b.due_date, b.amount, b.cancelled_at, b.cancel_reason,
      coalesce(p.paid, 0) as paid, coalesce(p.cleared, 0) as cleared, coalesce(p.clearing, 0) as clearing,
      coalesce(p.bounced, false) as bounced, coalesce(c.credited, 0) as credited,
      (now() at time zone 'Asia/Colombo')::date as today
    from unnest(bill_references) with ordinality as u(reference, n)
    join public.bills b on b.reference = u.reference
    left join paid p on p.bill_reference = b.reference
    left join credited c on c.bill_reference = b.reference
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'reference', s.reference, 'billNo', s.bill_no, 'customerId', s.customer_id, 'shop', s.shop, 'company', s.company,
    'billDate', s.bill_date, 'dueDate', s.due_date, 'amount', s.amount,
    'cancelled', case when s.cancelled_at is null then null else jsonb_build_object(
      'on', (s.cancelled_at at time zone 'Asia/Colombo')::date, 'reason', s.cancel_reason) end,
    'paid', s.paid, 'cleared', s.cleared, 'clearing', s.clearing, 'bounced', s.bounced, 'credited', s.credited,
    'balance', public.bill_balance_of(s.cancelled_at, s.amount, s.paid, s.credited),
    'late', s.today - s.due_date,
    'status', public.bill_status_of(s.cancelled_at, s.amount, s.paid, s.credited, s.due_date, s.today)
  ) order by s.n), '[]'::jsonb)
  from sums s
$$;

create function public.payments_json(payment_references text[])
returns jsonb language sql stable security definer set search_path = ''
as $$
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

-- Some bills with every payment, credit note and correction that touches them.
create function public.bill_slice_json(bill_references text[], payment_references text[])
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
      from public.audit_log l where l.entity = 'bills' and l.action = 'correct' and l.entity_id = any(bill_references))
  )
$$;

revoke all on function public.bill_rows_json(text[]), public.payments_json(text[]), public.bill_slice_json(text[], text[])
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Screens.
-- ---------------------------------------------------------------------------------------------

-- Dashboard and menu badges, one row per company (the screen adds them up for All companies):
-- money owed and overdue, this month's collections, cheques waiting, cheques ready to bank,
-- returned cheques not yet presented again, and the five most overdue bills.
create function public.credit_book_summary()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with open_bills as (
      select v.reference, v.company, v.balance, v.status, v.late from public.bill_state v where v.balance > 0
    ), owed as (
      select o.company, sum(o.balance) as outstanding,
        coalesce(sum(o.balance) filter (where o.status = 'Overdue'), 0) as overdue,
        count(*) filter (where o.status = 'Overdue') as overdue_bills
      from open_bills o group by o.company
    ), worst as (
      select w.company, array_agg(w.reference order by w.late desc, w.reference) as refs
      from (select o.company, o.reference, o.late,
              row_number() over (partition by o.company order by o.late desc, o.reference) as rank
            from open_bills o where o.status = 'Overdue') w
      where w.rank <= 5 group by w.company
    ), pay as (
      select coalesce(s.name, '') as company, p.state, p.received_on, c.cheque_date, c.cleared_on,
        coalesce(p.amount, (select sum(a.amount) from public.allocations a where a.payment_reference = p.reference)) as amount,
        p.state = 'bounced' and not exists (
          select 1 from public.cheques r join public.payments q on q.reference = r.payment_reference
          where r.redeposit_of = p.reference and q.reversed_at is null) as returned
      from public.payments p
      left join public.companies s on s.id = p.company_id
      left join public.cheques c on c.payment_reference = p.reference
      where p.reversed_at is null
        and (p.state <> 'cash' or p.received_on >= date_trunc('month', today)::date)
    ), money as (
      select y.company,
        coalesce(sum(y.amount) filter (where (y.state = 'cash' and date_trunc('month', y.received_on) = date_trunc('month', today))
          or (y.state = 'cleared' and date_trunc('month', y.cleared_on) = date_trunc('month', today))), 0) as collected,
        coalesce(sum(y.amount) filter (where y.state in ('in_hand', 'deposited')), 0) as waiting,
        count(*) filter (where y.state = 'in_hand' and y.cheque_date <= today) as ready,
        coalesce(sum(y.amount) filter (where y.state = 'in_hand' and y.cheque_date <= today), 0) as ready_amount,
        count(*) filter (where y.returned) as bounced,
        coalesce(sum(y.amount) filter (where y.returned), 0) as bounced_amount
      from pay y group by y.company
    ), names as (
      select company from owed union select company from money
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'company', m.company,
      'outstanding', coalesce(o.outstanding, 0), 'overdue', coalesce(o.overdue, 0), 'overdueBills', coalesce(o.overdue_bills, 0),
      'collected', coalesce(y.collected, 0), 'waiting', coalesce(y.waiting, 0),
      'ready', coalesce(y.ready, 0), 'readyAmount', coalesce(y.ready_amount, 0),
      'bounced', coalesce(y.bounced, 0), 'bouncedAmount', coalesce(y.bounced_amount, 0),
      'followUp', public.bill_rows_json(coalesce(w.refs, '{}'))
    ) order by m.company), '[]'::jsonb)
    from names m
    left join owed o on o.company = m.company
    left join money y on y.company = m.company
    left join worst w on w.company = m.company
  );
end;
$$;

-- FR-11, FR-15: one page of the bill list, newest first, with the count for each status tab.
-- Search matches the printed number, the BL- reference, the shop and its town.
create function public.credit_book_bill_list(
  company_name text default '', bill_status text default 'All', search_text text default '',
  route_name text default '', date_from date default null, date_to date default null,
  page_size integer default 50, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  needle text := lower(btrim(coalesce(search_text, '')));
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with base as (
      select v.reference, v.status, v.bill_date from public.bill_state v
      left join public.customers c on c.id = v.customer_id
      where (coalesce(company_name, '') = '' or v.company = company_name)
        and (date_from is null or v.bill_date >= date_from)
        and (date_to is null or v.bill_date <= date_to)
        and (coalesce(route_name, '') = '' or c.route = route_name)
        and (needle = '' or strpos(lower(coalesce(v.bill_no, '')), needle) > 0 or strpos(lower(v.reference), needle) > 0
          or strpos(lower(coalesce(c.shop_name, v.shop)), needle) > 0 or strpos(lower(coalesce(c.town, '')), needle) > 0)
    ), page as (
      select b.reference from base b
      where coalesce(bill_status, 'All') = 'All' or b.status = bill_status
      order by b.bill_date desc, b.reference desc
      limit greatest(1, least(page_size, 500)) offset greatest(0, page_offset)
    )
    select jsonb_build_object(
      'all', (select count(*) from base),
      'counts', (select coalesce(jsonb_object_agg(x.status, x.n), '{}'::jsonb)
        from (select b.status, count(*) as n from base b group by b.status) x),
      'rows', public.bill_rows_json(array(select p.reference from page p))
    )
  );
end;
$$;

-- FR-16: one bill with its payments, credit notes and corrections. Null if there is no such bill.
create function public.credit_book_bill(bill_reference text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.bills b where b.reference = credit_book_bill.bill_reference) then
    return null;
  end if;
  return public.bill_slice_json(array[credit_book_bill.bill_reference], array(
    select a.payment_reference from public.allocations a
    where a.bill_reference = credit_book_bill.bill_reference order by a.payment_reference));
end;
$$;

-- FR-38: one shop's bills and payments, for its page, its statement and the payment form.
create function public.credit_book_customer(customer_id integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  refs text[];
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  refs := array(select b.reference from public.bills b where b.customer_id = credit_book_customer.customer_id order by b.reference);
  return public.bill_slice_json(refs, array(
    select p.reference from public.payments p where p.customer_id = credit_book_customer.customer_id
    union
    select a.payment_reference from public.allocations a where a.bill_reference = any(refs)
    order by 1));
end;
$$;

-- FR-6: one page of shops, most owed first, with what each owes, its overdue amount, what it owes
-- every company (for the credit limit) and its oldest overdue bill in days.
create function public.credit_book_customer_list(
  company_name text default '', search_text text default '', page_size integer default 50, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  scope text := coalesce(company_name, '');
  needle text := lower(btrim(coalesce(search_text, '')));
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with shops as (
      select c.id, c.shop_name, c.town from public.customers c
      where (scope = '' or exists (select 1 from public.customer_companies cc join public.companies s on s.id = cc.company_id
          where cc.customer_id = c.id and cc.active and s.name = scope))
        and (needle = '' or strpos(lower(c.shop_name), needle) > 0 or strpos(lower(c.town), needle) > 0)
    ), owed as (
      select v.customer_id,
        coalesce(sum(v.balance) filter (where scope = '' or v.company = scope), 0) as outstanding,
        coalesce(sum(v.balance) filter (where (scope = '' or v.company = scope) and v.status = 'Overdue'), 0) as overdue,
        sum(v.balance) as owed_all,
        coalesce(max(v.late) filter (where (scope = '' or v.company = scope) and v.late > 0), 0) as oldest
      from public.bill_state v
      where v.balance > 0 and v.customer_id in (select id from shops)
      group by v.customer_id
    ), rows as (
      select s.id, s.shop_name, s.town, coalesce(o.outstanding, 0) as outstanding, coalesce(o.overdue, 0) as overdue,
        coalesce(o.owed_all, 0) as owed_all, coalesce(o.oldest, 0) as oldest
      from shops s left join owed o on o.customer_id = s.id
    )
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'outstanding', r.outstanding, 'overdue', r.overdue,
          'all', r.owed_all, 'oldest', r.oldest) order by r.outstanding desc, r.shop_name, r.town)
        from (select * from rows order by outstanding desc, shop_name, town
              limit greatest(1, least(page_size, 500)) offset greatest(0, page_offset)) r), '[]'::jsonb)
    )
  );
end;
$$;

-- FR-39: what each shop owes, by days past the due date: not yet due, 1–30, 31–60, 61–90, over 90.
create function public.credit_book_ageing(company_name text default '')
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('customerId', x.customer_id, 'buckets', jsonb_build_array(x.b0, x.b1, x.b2, x.b3, x.b4))
      order by x.customer_id), '[]'::jsonb)
    from (
      select v.customer_id,
        coalesce(sum(v.balance) filter (where v.late <= 0), 0) as b0,
        coalesce(sum(v.balance) filter (where v.late between 1 and 30), 0) as b1,
        coalesce(sum(v.balance) filter (where v.late between 31 and 60), 0) as b2,
        coalesce(sum(v.balance) filter (where v.late between 61 and 90), 0) as b3,
        coalesce(sum(v.balance) filter (where v.late > 90), 0) as b4
      from public.bill_state v
      where v.balance > 0 and v.customer_id is not null
        and (coalesce(company_name, '') = '' or v.company = company_name)
      group by v.customer_id
    ) x
  );
end;
$$;

-- FR-23 to FR-26: one page of cheques in a tab, with the count for each tab and the amount in view.
-- Cheques in hand come soonest first; the other tabs latest first. A reversed cheque is only under All.
create function public.credit_book_cheque_list(
  company_name text default '', tab text default 'Received', page_size integer default 50, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  wanted text := case tab when 'Received' then 'in_hand' when 'Deposited' then 'deposited'
    when 'Cleared' then 'cleared' when 'Bounced' then 'bounced' else null end;
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with base as (
      select p.reference, p.state, p.reversed_at is not null as reversed, c.cheque_date,
        coalesce(p.amount, (select sum(a.amount) from public.allocations a where a.payment_reference = p.reference)) as amount
      from public.payments p
      left join public.cheques c on c.payment_reference = p.reference
      left join public.companies s on s.id = p.company_id
      where p.method = 'cheque' and (coalesce(company_name, '') = '' or s.name = company_name)
    ), in_tab as (
      select * from base b where wanted is null or (not b.reversed and b.state = wanted)
    ), page as (
      select b.reference, row_number() over (order by
          case when wanted = 'in_hand' then b.cheque_date end asc nulls last,
          case when wanted = 'in_hand' then null else b.cheque_date end desc nulls last,
          b.reference) as n
      from in_tab b
      order by n limit greatest(1, least(page_size, 500)) offset greatest(0, page_offset)
    )
    select jsonb_build_object(
      'counts', jsonb_build_object(
        'Received', (select count(*) from base where not reversed and state = 'in_hand'),
        'Deposited', (select count(*) from base where not reversed and state = 'deposited'),
        'Cleared', (select count(*) from base where not reversed and state = 'cleared'),
        'Bounced', (select count(*) from base where not reversed and state = 'bounced'),
        'All', (select count(*) from base)),
      'amount', (select coalesce(sum(amount), 0) from in_tab where not reversed),
      'rows', public.payments_json(array(select p.reference from page p order by p.n))
    )
  );
end;
$$;

-- BR-7: earlier payments with the same cheque number and bank, for the duplicate warning.
create function public.credit_book_cheque_lookup(cheque_no text, bank_name text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return public.payments_json(array(
    select c.payment_reference from public.cheques c join public.banks k on k.id = c.bank_id
    where c.cheque_no = credit_book_cheque_lookup.cheque_no and k.name = credit_book_cheque_lookup.bank_name
    order by c.payment_reference));
end;
$$;

-- Catalog: plus the reference the next bill will get, shown on the new bill form as "assigned on save".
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

revoke all on function
  public.credit_book_summary(),
  public.credit_book_bill_list(text, text, text, text, date, date, integer, integer),
  public.credit_book_bill(text),
  public.credit_book_customer(integer),
  public.credit_book_customer_list(text, text, integer, integer),
  public.credit_book_ageing(text),
  public.credit_book_cheque_list(text, text, integer, integer),
  public.credit_book_cheque_lookup(text, text)
  from public, anon, authenticated;
grant execute on function
  public.credit_book_summary(),
  public.credit_book_bill_list(text, text, text, text, date, date, integer, integer),
  public.credit_book_bill(text),
  public.credit_book_customer(integer),
  public.credit_book_customer_list(text, text, integer, integer),
  public.credit_book_ageing(text),
  public.credit_book_cheque_list(text, text, integer, integer),
  public.credit_book_cheque_lookup(text, text)
  to authenticated;

commit;
