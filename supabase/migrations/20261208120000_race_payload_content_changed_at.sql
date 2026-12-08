-- Keep collector content_changed_at on the race-detail payload so og:updated_time
-- can match sitemap lastmod. The view calls this function, so replacing the
-- function is enough; races_for_pages does not need to be recreated.

create or replace function public.race_payload_for_pages(payload jsonb)
returns jsonb
language sql
immutable
parallel safe
as $$
  select case
    when payload is null then null
    else jsonb_strip_nulls(
      jsonb_build_object(
        'images', payload -> 'images',
        'supplied_images', payload -> 'supplied_images',
        'supplied_at', payload -> 'supplied_at',
        'supplied_ids', payload -> 'supplied_ids',
        'nearest_city', payload -> 'nearest_city',
        'nearby_cities', payload -> 'nearby_cities',
        'location', payload -> 'location',
        'description', payload -> 'description',
        'additional', payload -> 'additional',
        'additional_info', payload -> 'additional_info',
        'course_highlights', payload -> 'course_highlights',
        'type_local', payload -> 'type_local',
        'distance_verbose', payload -> 'distance_verbose',
        'name', payload -> 'name',
        'organizer', payload -> 'organizer',
        'contact', payload -> 'contact',
        'website', payload -> 'website',
        'registration_url', payload -> 'registration_url',
        'race_info_url', payload -> 'race_info_url',
        'start_time', payload -> 'start_time',
        'price_range', payload -> 'price_range',
        'price_tiers', payload -> 'price_tiers',
        'registration_close_date', payload -> 'registration_close_date',
        'is_series', payload -> 'is_series',
        'fb_link', payload -> 'fb_link',
        'ig_link', payload -> 'ig_link',
        'estimated_dates', payload -> 'estimated_dates',
        'date_status', payload -> 'date_status',
        'created_date', payload -> 'created_date',
        'content_changed_at', payload -> 'content_changed_at',
        'distances', payload -> 'distances',
        'distance_keywords', payload -> 'distance_keywords',
        'distance_m', payload -> 'distance_m',
        'analytics', payload -> 'analytics'
      )
    )
  end
$$;
