-- Step 8 (FR-38, BR-3): a returned cheque that was presented again needs no more attention.
-- The dashboard already leaves it out of "Bounced cheques"; the cheque list now names the
-- payment that presented it again, so the Bounced tab shows which ones are done.
-- Only the internal payments_json changes: its cheque details gain redepositedAs.
begin;

create or replace function public.payments_json(payment_references text[])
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

commit;
