-- Run after schema.sql, including on existing projects. Safe to rerun.
create table if not exists public.menu_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  sender_username text not null,
  recipient_username text not null,
  start_date date not null,
  menu jsonb not null,
  shared_at timestamptz not null default now(),
  unique(owner_id, recipient_id, start_date),
  check(owner_id <> recipient_id),
  check(public.valid_menu(menu, start_date))
);
create index if not exists menu_shares_recipient on public.menu_shares(recipient_id, shared_at desc);
alter table public.menu_shares enable row level security;
revoke all on public.menu_shares from anon, authenticated;
grant select, delete on public.menu_shares to authenticated;
drop policy if exists share_participants_read on public.menu_shares;
create policy share_participants_read on public.menu_shares for select to authenticated
  using ((select auth.uid()) in (owner_id, recipient_id));
drop policy if exists share_owner_revoke on public.menu_shares;
create policy share_owner_revoke on public.menu_shares for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- Resolve only an exact username, without exposing an account directory.
-- Copy a saved menu; recipients never gain access to originals or history.
create or replace function public.share_menu(week date, username text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sender uuid := auth.uid(); recipient uuid; sender_name text; snapshot jsonb; share_id uuid;
begin
  if sender is null or username !~ '^[A-Za-z0-9_]{3,24}$' or username is null then
    raise exception 'Invalid sharing request';
  end if;
  perform 1 from auth.users where id = sender for update;
  select split_part(email, '@', 1) into sender_name from auth.users where id = sender;
  select id into recipient from auth.users where lower(email) = lower(username) || '@menu-users.invalid';
  if recipient is null or recipient = sender then raise exception 'Recipient unavailable'; end if;
  select menu into snapshot from public.menus where user_id = sender and start_date = week;
  if snapshot is null then raise exception 'Save this menu before sharing'; end if;
  if (select count(*) from public.menu_shares where owner_id = sender) >= 100
    and not exists(select 1 from public.menu_shares where owner_id = sender and recipient_id = recipient and start_date = week) then
    raise exception 'Sharing limit reached';
  end if;
  insert into public.menu_shares(owner_id, recipient_id, sender_username, recipient_username, start_date, menu)
    values(sender, recipient, sender_name, lower(username), week, snapshot)
    on conflict(owner_id, recipient_id, start_date) do update set menu = excluded.menu, shared_at = clock_timestamp()
    returning id into share_id;
  return share_id;
end;
$$;
revoke all on function public.share_menu(date, text) from public, anon;
grant execute on function public.share_menu(date, text) to authenticated;
