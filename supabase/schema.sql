-- Run once in Supabase SQL Editor. No service-role key is used by the app.
create or replace function public.valid_menu(value jsonb, week date)
returns boolean language plpgsql immutable set search_path = '' as $$
declare day jsonb; meal jsonb; dish jsonb; idx integer := 0;
begin
  if jsonb_typeof(value) is distinct from 'object' or value->>'startDate' is distinct from week::text
    or jsonb_typeof(value->'title') is distinct from 'string'
    or length(btrim(value->>'title')) not between 1 and 30
    or jsonb_typeof(value->'days') is distinct from 'array' or jsonb_array_length(value->'days') <> 7
    or week < date '2000-01-01' or week > date '2100-12-25' then return false; end if;
  for day in select * from jsonb_array_elements(value->'days') loop
    if day->>'date' is distinct from (week + idx)::text or jsonb_typeof(day->'combined') is distinct from 'boolean' then return false; end if;
    foreach meal in array array[day->'lunch', day->'dinner'] loop
      if jsonb_typeof(meal) is distinct from 'array' or jsonb_array_length(meal) > 8 then return false; end if;
      for dish in select * from jsonb_array_elements(meal) loop
        if jsonb_typeof(dish) <> 'string' or length(dish #>> '{}') > 80 then return false; end if;
      end loop;
    end loop;
    idx := idx + 1;
  end loop;
  return true;
exception when others then return false;
end;
$$;

create table public.menus (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  start_date date not null,
  menu jsonb not null,
  menu_title text generated always as (menu->>'title') stored,
  revision uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  primary key (user_id, start_date),
  constraint valid_menu_content check (public.valid_menu(menu, start_date) is true)
);
create table public.menu_versions (
  user_id uuid not null references auth.users(id) on delete cascade,
  start_date date not null,
  revision uuid not null,
  menu jsonb not null,
  saved_at timestamptz not null,
  primary key (user_id, start_date, revision)
);
create index menu_versions_history on public.menu_versions(user_id, start_date, saved_at desc);
alter table public.menus enable row level security;
alter table public.menu_versions enable row level security;
revoke all on public.menus, public.menu_versions from anon, authenticated;
grant select, insert, update on public.menus to authenticated;
grant select on public.menu_versions to authenticated;
create policy own_menus_read on public.menus for select to authenticated using ((select auth.uid()) = user_id);
create policy own_menus_insert on public.menus for insert to authenticated with check ((select auth.uid()) = user_id);
create policy own_menus_update on public.menus for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_versions_read on public.menu_versions for select to authenticated using ((select auth.uid()) = user_id);

-- Controlled trigger writes immutable snapshots; clients cannot write versions.
create or replace function public.archive_menu_version()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id or new.start_date is distinct from old.start_date then
    raise exception 'Menu owner and week cannot change';
  end if;
  insert into public.menu_versions(user_id, start_date, revision, menu, saved_at)
    values(old.user_id, old.start_date, old.revision, old.menu, old.updated_at)
    on conflict do nothing;
  delete from public.menu_versions where user_id = old.user_id and start_date = old.start_date
    and revision not in (select revision from public.menu_versions where user_id = old.user_id and start_date = old.start_date order by saved_at desc, revision desc limit 20);
  new.updated_at := clock_timestamp();
  new.revision := gen_random_uuid();
  return new;
end;
$$;
revoke all on function public.archive_menu_version() from public, anon, authenticated;
create trigger archive_menu_before_update before update on public.menus
  for each row execute function public.archive_menu_version();
