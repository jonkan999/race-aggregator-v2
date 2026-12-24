-- Route newsletter popup + race detail analytics through Vercel API handlers
-- (bot filtering + service role). Revoke direct anon/authenticated RPC access.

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
) from anon, authenticated;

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

revoke execute on function public.record_race_detail_page_view(
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  text
) from anon, authenticated;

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