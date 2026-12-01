begin;

alter table public.bills add column bill_date date
  check (bill_date <= due_date);

alter table public.payments
  add column received_on date,
  add column recorded_at timestamptz,
  add column recorded_by uuid,
  add column request_id uuid unique,
  add column request_payload jsonb;

create sequence public.cash_receipt_number;
revoke all on sequence public.cash_receipt_number from public, anon, authenticated;

create function public.record_cash_payment(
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

revoke all on function public.record_cash_payment(uuid, text, text, text[], integer, date)
  from public, anon, authenticated;
grant execute on function public.record_cash_payment(uuid, text, text, text[], integer, date)
  to authenticated;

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
        'reference', reference, 'shop', shop, 'company', company,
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
