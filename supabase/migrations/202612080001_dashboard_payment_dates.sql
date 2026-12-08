begin;

-- The dashboard needs each payment's received date ("Collected in December") and its
-- reference, so the pieces of one payment split across several bills can be grouped again.
-- Same function as in 202612030001_customers_bills.sql, plus paymentReference and receivedOn.
-- Read-only; no tables or data change. receivedOn is null for older payments recorded without a date.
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
    )
  );
end;
$$;

commit;
