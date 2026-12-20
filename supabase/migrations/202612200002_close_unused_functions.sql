-- Security fix: five functions the app no longer calls can no longer be called through the API.
-- Paged versions replaced them (202612110001, 202612150001), but any staff member could still run
-- them, and credit_book_dashboard returns the whole ledger: about 9 s with 100,000 bills, so calling it
-- again and again would slow Credit Book down for everyone. The tests still use them, as the database
-- owner, to check the paged versions against a simple reference. No data is added.
begin;

do $$
declare
  old_function record;
begin
  for old_function in select p.oid::regprocedure as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in
        ('credit_book_dashboard', 'credit_book_ageing', 'credit_book_collections', 'credit_book_bank_run', 'record_cash_payment') loop
    execute format('revoke all on function %s from public, anon, authenticated', old_function.name);
  end loop;
end;
$$;

commit;
