-- Visitor paths for the link heatmap.
-- Anonymous by design: no IP, no user agent, no account. `session` is a random id
-- the browser makes per tab (sessionStorage), so one visit's path can be rebuilt
-- but visits can't be tied to a person or to each other.
-- Only the Netlify function (service role key) reads or writes; RLS blocks everyone else.

create table if not exists public.link_hops (
  id          bigint generated always as identity primary key,
  session     text        not null check (char_length(session) between 8 and 40),
  from_title  text        not null check (char_length(from_title) between 1 and 300),
  to_title    text        not null check (char_length(to_title) between 1 and 300),
  created_at  timestamptz not null default now()
);
create index if not exists link_hops_session_idx on public.link_hops (session, created_at);

-- Running totals per link, so a page's heatmap is one indexed read.
create table if not exists public.link_heat (
  from_key  text   not null,
  to_key    text   not null,
  to_title  text   not null,
  n         bigint not null default 0,
  primary key (from_key, to_key)
);

alter table public.link_hops enable row level security;
alter table public.link_heat enable row level security;
-- Belt and braces: no direct table access over the public Data API at all.
revoke all on table public.link_hops, public.link_heat from anon, authenticated;

-- Keys match the app's titleKey(): underscores to spaces, collapsed whitespace, lowercase.
create or replace function public.wn_title_key(t text) returns text
language sql immutable as $$
  select lower(btrim(regexp_replace(replace(t, '_', ' '), '\s+', ' ', 'g')))
$$;

create or replace function public.record_hop(p_session text, p_from text, p_to text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if wn_title_key(p_from) = wn_title_key(p_to) then return; end if;
  insert into link_hops (session, from_title, to_title) values (p_session, p_from, p_to);
  insert into link_heat (from_key, to_key, to_title, n)
  values (wn_title_key(p_from), wn_title_key(p_to), p_to, 1)
  on conflict (from_key, to_key) do update set n = link_heat.n + 1, to_title = excluded.to_title;
end $$;

create or replace function public.page_heat(p_from text)
returns table (to_key text, n bigint) language sql stable security definer set search_path = public as $$
  select to_key, n from link_heat where from_key = wn_title_key(p_from) order by n desc limit 1000
$$;

revoke all on function public.record_hop(text, text, text) from public, anon, authenticated;
revoke all on function public.page_heat(text) from public, anon, authenticated;
grant execute on function public.record_hop(text, text, text) to service_role;
grant execute on function public.page_heat(text) to service_role;
