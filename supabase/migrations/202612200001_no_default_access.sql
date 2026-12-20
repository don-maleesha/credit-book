-- Security fix: nothing in the public schema is open to the API unless a migration grants it.
-- Supabase gives the API roles (anon = not signed in, authenticated = signed in) rights on every new
-- table, function and sequence. Each migration so far took them away by hand, but the six id counters
-- of identity columns were missed: anyone could advance them and waste or skip ids. No data is added.
begin;

do $$
declare
  counter record;
begin
  for counter in select c.oid::regclass as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'S' loop
    execute format('revoke all on sequence %s from public, anon, authenticated', counter.name);
  end loop;
end;
$$;

-- From now on, new tables and counters made by migrations start closed. Functions cannot: Postgres
-- lets everyone run a new function, so each migration still says "revoke all on function ... from
-- public, anon, authenticated" and grants only what the app calls. src/api/access.database.test.ts
-- fails if one forgets.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

commit;
