-- Visitor counts and share-link counts for the private admin dashboard.
-- One row per visit (browser tab), with an approximate location from Netlify's
-- edge geolocation: country, region, city and coordinates rounded to 0.1° (~10 km).
-- No IP address, user agent or account is stored. `session` is the same random
-- per-tab id the link heatmap uses. Only the Netlify function (service role) can write.

create table if not exists public.visits (
  session     text primary key check (char_length(session) between 8 and 40),
  country     text check (country is null or country ~ '^[A-Z]{2}$'),
  region      text check (region is null or char_length(region) <= 100),
  city        text check (city is null or char_length(city) <= 100),
  lat         numeric(4,1) check (lat is null or lat between -90 and 90),
  lon         numeric(4,1) check (lon is null or lon between -180 and 180),
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);
create index if not exists visits_first_seen_idx on public.visits (first_seen);

alter table public.visits enable row level security;
revoke all on table public.visits from anon, authenticated;

create or replace function public.record_visit(p_session text, p_country text, p_region text, p_city text, p_lat numeric, p_lon numeric)
returns void language sql security definer set search_path = public as $$
  insert into visits (session, country, region, city, lat, lon)
  values (p_session, upper(nullif(p_country, '')), nullif(left(p_region, 100), ''), nullif(left(p_city, 100), ''), round(p_lat, 1), round(p_lon, 1))
  on conflict (session) do update set last_seen = now()
$$;

revoke all on function public.record_visit(text, text, text, text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.record_visit(text, text, text, text, numeric, numeric) to service_role;

-- Short share links created (ids are content-addressed, so the same trail counts once).
-- Only the id, size and time are kept, never the trail itself (that stays in Netlify Blobs).
create table if not exists public.share_links (
  id          text primary key check (id ~ '^[a-z0-9]{6,16}$'),
  pages       int  check (pages is null or pages between 0 and 100000),
  created_at  timestamptz not null default now()
);
alter table public.share_links enable row level security;
revoke all on table public.share_links from anon, authenticated;

create or replace function public.record_share(p_id text, p_pages int)
returns void language sql security definer set search_path = public as $$
  insert into share_links (id, pages) values (p_id, p_pages) on conflict (id) do nothing
$$;
revoke all on function public.record_share(text, int) from public, anon, authenticated;
grant execute on function public.record_share(text, int) to service_role;
