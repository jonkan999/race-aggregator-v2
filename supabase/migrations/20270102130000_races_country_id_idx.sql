-- Seed paging reads every race for one market ordered by id:
--   select id, domain_name, published from races
--   where country_code = $1 and id > $2
--   order by id
--   limit 1000
-- Without (country_code, id) Postgres walks races_pkey and filters country_code,
-- which took ~7s for PL and hit the API statement timeout (57014) under load.
create index if not exists races_country_id_idx
  on public.races (country_code, id);
