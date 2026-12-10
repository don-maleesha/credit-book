-- Step 9 reports. Both functions only read. The statement (FR-40) and the ageing report (FR-41)
-- use the existing credit_book_customer and credit_book_ageing.
begin;

-- FR-43: payments by the day they were received.
create index payment_received_on on public.payments (received_on);

-- FR-43: collections received in a date range, for cash reconciliation. Totals by company and
-- method count only payments that still stand (not reversed, cheque not returned); the list shows
-- every payment received in the range, oldest first, so it matches the receipt book.
create function public.credit_book_collections(
  company_name text default '', date_from date default null, date_to date default null, row_limit integer default 2000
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
        limit greatest(1, least(row_limit, 5000))))
    )
  );
end;
$$;

-- FR-42: the bank run list. Cheques still in hand whose date has come by the given day
-- (today if none), earliest cheque date first.
create function public.credit_book_bank_run(company_name text default '', up_to date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  last_day date := coalesce(up_to, (now() at time zone 'Asia/Colombo')::date);
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return public.payments_json(array(
    select p.reference from public.payments p
    join public.cheques c on c.payment_reference = p.reference
    join public.banks k on k.id = c.bank_id
    left join public.companies s on s.id = p.company_id
    where p.state = 'in_hand' and p.reversed_at is null and c.cheque_date <= last_day
      and (coalesce(company_name, '') = '' or s.name = company_name)
    order by c.cheque_date, k.name, p.reference
    limit 2000));
end;
$$;

revoke all on function public.credit_book_collections(text, date, date, integer), public.credit_book_bank_run(text, date)
  from public, anon, authenticated;
grant execute on function public.credit_book_collections(text, date, date, integer), public.credit_book_bank_run(text, date)
  to authenticated;

commit;
