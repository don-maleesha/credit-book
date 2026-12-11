-- NFR-1: the reports and the shop statement come a page at a time, like the bill, shop and cheque
-- lists. Each function sends one page, the number of rows in all, and the totals for the whole
-- report, so a screen never loads more than it shows. Print and Excel ask for every row at once
-- (up to 10,000). Only new read functions; the earlier ones stay for existing callers.
begin;

-- FR-41: the ageing report, a page of shops. Shops with the most money 31 days or more late come
-- first, then the most owed. totals: the five buckets for every shop, not just this page.
create function public.credit_book_ageing_page(
  company_name text default '', page_size integer default 10, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with x as (
      select v.customer_id,
        coalesce(sum(v.balance) filter (where v.late <= 0), 0)::bigint as b0,
        coalesce(sum(v.balance) filter (where v.late between 1 and 30), 0)::bigint as b1,
        coalesce(sum(v.balance) filter (where v.late between 31 and 60), 0)::bigint as b2,
        coalesce(sum(v.balance) filter (where v.late between 61 and 90), 0)::bigint as b3,
        coalesce(sum(v.balance) filter (where v.late > 90), 0)::bigint as b4
      from public.bill_state v
      where v.balance > 0 and v.customer_id is not null
        and (coalesce(company_name, '') = '' or v.company = company_name)
      group by v.customer_id
    )
    select jsonb_build_object(
      'count', (select count(*) from x),
      'totals', (select jsonb_build_array(coalesce(sum(b0), 0), coalesce(sum(b1), 0), coalesce(sum(b2), 0), coalesce(sum(b3), 0), coalesce(sum(b4), 0)) from x),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('customerId', p.customer_id, 'buckets', jsonb_build_array(p.b0, p.b1, p.b2, p.b3, p.b4)) order by p.n)
        from (select x.*, row_number() over (order by x.b2 + x.b3 + x.b4 desc, x.b0 + x.b1 + x.b2 + x.b3 + x.b4 desc, x.customer_id) as n from x
              order by n limit greatest(1, least(coalesce(page_size, 10), 10000)) offset greatest(0, coalesce(page_offset, 0))) p), '[]'::jsonb)
    )
  );
end;
$$;

-- FR-41: collections in a date range, a page of payments, oldest first. totals and count cover
-- the whole range, as in credit_book_collections.
create function public.credit_book_collections_page(
  company_name text default '', date_from date default null, date_to date default null,
  page_size integer default 10, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with base as (
      select p.reference, p.received_on, p.method, p.state, p.reversed_at is not null as reversed, coalesce(s.name, '') as company,
        coalesce(p.amount, (select sum(a.amount) from public.allocations a where a.payment_reference = p.reference)) as amount
      from public.payments p
      left join public.companies s on s.id = p.company_id
      where p.received_on is not null
        and (date_from is null or p.received_on >= date_from)
        and (date_to is null or p.received_on <= date_to)
        and (coalesce(company_name, '') = '' or s.name = company_name)
    )
    select jsonb_build_object(
      'totals', (select coalesce(jsonb_agg(jsonb_build_object('company', t.company, 'method', t.method, 'count', t.n, 'amount', t.amount)
          order by t.company, t.method), '[]'::jsonb)
        from (select b.company, b.method, count(*) as n, sum(b.amount) as amount from base b
              where not b.reversed and b.state <> 'bounced' group by b.company, b.method) t),
      'count', (select count(*) from base),
      'rows', public.payments_json(array(select b.reference from base b order by b.received_on, b.reference
        limit greatest(1, least(coalesce(page_size, 10), 10000)) offset greatest(0, coalesce(page_offset, 0))))
    )
  );
end;
$$;

-- FR-42: the bank run list, a page of cheques in hand dated up to the given day (today if none),
-- earliest first. count and amount cover the whole list.
create function public.credit_book_bank_run_page(
  company_name text default '', up_to date default null, page_size integer default 10, page_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  last_day date := coalesce(up_to, (now() at time zone 'Asia/Colombo')::date);
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return (
    with run as (
      select p.reference, p.amount, c.cheque_date, k.name as bank from public.payments p
      join public.cheques c on c.payment_reference = p.reference
      join public.banks k on k.id = c.bank_id
      left join public.companies s on s.id = p.company_id
      where p.state = 'in_hand' and p.reversed_at is null and c.cheque_date <= last_day
        and (coalesce(company_name, '') = '' or s.name = company_name)
    )
    select jsonb_build_object(
      'count', (select count(*) from run),
      'amount', (select coalesce(sum(amount), 0) from run),
      'rows', public.payments_json(array(select r.reference from run r order by r.cheque_date, r.bank, r.reference
        limit greatest(1, least(coalesce(page_size, 10), 10000)) offset greatest(0, coalesce(page_offset, 0))))
    )
  );
end;
$$;

-- FR-40: a shop's statement, a page of lines with the running balance. Lines: each bill (debit),
-- its credit notes (credit) and their cancellation (debit), a cancelled bill (credit), each payment
-- (credit), a reversal (debit) and a returned cheque (debit). In date order; on one day bills come
-- first, then payments and credit notes, then what follows them. An opening payment (FR-47) has no
-- date of its own and sits under its bill. With date_from the lines before it add up to opening
-- (balance brought forward); lines after date_to are left out and closing is the balance at date_to.
-- uncleared: a cheque not yet cleared is counted as paid in that balance.
create function public.credit_book_statement(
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
        null::text as cheque_no, null::text as bank, '[]'::jsonb as bills, false as opening, false as uncleared
      from b
      union all
      select n.issued_on, 1, 1, n.reference, 'creditNote', b.reference, b.bill_no, b.company, n.reason, 0, n.amount, n.cancelled_at is not null,
        null, null, '[]'::jsonb, false, false
      from public.credit_notes n join b on b.reference = n.bill_reference
      union all
      select (n.cancelled_at at time zone 'Asia/Colombo')::date, 2, 1, n.reference, 'noteCancelled', b.reference, b.bill_no, b.company, n.cancel_reason,
        n.amount, 0, false, null, null, '[]'::jsonb, false, false
      from public.credit_notes n join b on b.reference = n.bill_reference
      where n.cancelled_at is not null
      union all
      select (b.cancelled_at at time zone 'Asia/Colombo')::date, 2, 0, b.reference, 'billCancelled', b.reference, b.bill_no, b.company, b.cancel_reason,
        0, b.amount, false, null, null, '[]'::jsonb, false, false
      from b where b.cancelled_at is not null
      union all
      select p.on_day, 1, 2, p.reference, 'payment', null, null, p.company, null, 0, p.amount, p.reversed_at is not null,
        p.cheque_no, p.bank, p.bills, p.opening, p.cheque_no is not null and p.reversed_at is null and p.state in ('in_hand', 'deposited')
      from p
      union all
      select (p.reversed_at at time zone 'Asia/Colombo')::date, 2, 2, p.reference, 'reversal', null, null, p.company, p.reversal_reason,
        p.amount, 0, false, p.cheque_no, p.bank, '[]'::jsonb, false, false
      from p where p.reversed_at is not null and p.state <> 'bounced'
      union all
      select p.bounced_on, 2, 2, p.reference, 'returned', null, null, p.company, p.bounce_reason,
        p.amount, 0, false, p.cheque_no, p.bank, '[]'::jsonb, false, false
      from p where p.state = 'bounced'
    ), ordered as (
      select l.*, coalesce(l.d, '-infinity'::date) as at,
        sum(l.debit - l.credit) over w as balance, row_number() over w as n
      from lines l
      window w as (order by coalesce(l.d, '-infinity'::date), l.step, l.grp, l.id collate "C" rows unbounded preceding)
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

revoke all on function public.credit_book_ageing_page(text, integer, integer),
  public.credit_book_collections_page(text, date, date, integer, integer),
  public.credit_book_bank_run_page(text, date, integer, integer),
  public.credit_book_statement(integer, text, date, date, integer, integer)
  from public, anon, authenticated;
grant execute on function public.credit_book_ageing_page(text, integer, integer),
  public.credit_book_collections_page(text, date, date, integer, integer),
  public.credit_book_bank_run_page(text, date, integer, integer),
  public.credit_book_statement(integer, text, date, date, integer, integer)
  to authenticated;

commit;
