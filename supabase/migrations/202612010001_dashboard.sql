begin;

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'clerk'))
);

create table public.bills (
  reference text primary key check (btrim(reference) <> ''),
  shop text not null check (btrim(shop) <> ''),
  company text not null check (company in ('Raigam', 'Wijaya Products', 'Prima', 'Samahan')),
  due_date date not null,
  amount integer not null check (amount > 0)
);

create table public.payments (
  reference text primary key check (btrim(reference) <> ''),
  state text not null check (state in ('cash', 'in_hand', 'deposited', 'cleared', 'bounced'))
);

create table public.allocations (
  bill_reference text not null references public.bills(reference),
  payment_reference text not null references public.payments(reference),
  amount integer not null check (amount > 0),
  primary key (bill_reference, payment_reference)
);

alter table public.staff enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;
alter table public.allocations enable row level security;

revoke all on public.staff, public.bills, public.payments, public.allocations
  from public, anon, authenticated;

create function public.credit_book_dashboard()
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
        'dueDate', due_date, 'amount', amount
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

revoke all on function public.credit_book_dashboard() from public, anon, authenticated;
grant execute on function public.credit_book_dashboard() to authenticated;

commit;
