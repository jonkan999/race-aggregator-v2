-- Route newsletter popup + race detail analytics through Vercel API handlers
-- (bot filtering + service role). Revoke direct public/anon/authenticated RPC access.
-- Functions are also executable by PUBLIC in Postgres unless revoked explicitly.

revoke execute on function public.record_newsletter_popup_event(
  text,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  jsonb,
  jsonb
) from public, anon, authenticated;

revoke execute on function public.record_race_detail_page_view(
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text
) from public, anon, authenticated;

do $$
begin
  revoke execute on function public.record_newsletter_popup_event(
    uuid,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    jsonb,
    jsonb
  ) from public, anon, authenticated;
exception
  when undefined_function then
    null;
end;
$$;

grant execute on function public.record_newsletter_popup_event(
  text,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  jsonb,
  jsonb
) to service_role;

do $$
begin
  grant execute on function public.record_newsletter_popup_event(
    uuid,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    text,
    jsonb,
    jsonb
  ) to service_role;
exception
  when undefined_function then
    null;
end;
$$;

grant execute on function public.record_race_detail_page_view(
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text
) to service_role;