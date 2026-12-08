// Pure builder for the schema.org Event JSON-LD of a race page (plain JS so node --test can import it).
import { parsePriceAmount, parsePriceRange, truncateAtWord } from './seoMeta.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const EVENT_STATUS = {
  scheduled: 'https://schema.org/EventScheduled',
  cancelled: 'https://schema.org/EventCancelled',
  postponed: 'https://schema.org/EventPostponed',
  rescheduled: 'https://schema.org/EventRescheduled',
};

/** "09:30", "9.30", "09:00:00" -> "09:30:00"; anything else -> null. */
export function startTimeToIso(value) {
  const match = String(value ?? '').match(/^\s*(\d{1,2})[:.](\d{2})(?::\d{2})?\s*$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${match[2]}:00`;
}

function validCoordinate(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (latitude == null || longitude == null || latitude === '' || longitude === '') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { latitude: Math.round(lat * 1e5) / 1e5, longitude: Math.round(lng * 1e5) / 1e5 };
}

function httpUrl(value) {
  const text = String(value ?? '').trim();
  return /^https?:\/\/\S+$/i.test(text) ? text : undefined;
}

function normalizedDateStatus(dateStatus) {
  return String(dateStatus ?? '').trim().toLowerCase();
}

/**
 * Google treats a missing eventStatus as EventScheduled. An estimated date is not a
 * scheduled event, so the page emits no Event at all (returns null here). SportsEvent is
 * not a safer substitute: it is an Event subtype and would still assert the guessed date.
 *
 * Confirmed, cancelled, and postponed editions always get a status. A past confirmed
 * edition keeps EventScheduled: schema.org defines that as taking place or having taken
 * place on startDate. Organizer dates that are today or later stay confirmed in the
 * published row (the collector does not replace them with an estimate), so they still
 * resolve to EventScheduled.
 */
export function eventStatusFor({ isEstimated = false, dateStatus } = {}) {
  if (isEstimated) return null;
  const status = normalizedDateStatus(dateStatus);
  if (status === 'estimated') return null;
  if (status === 'cancelled' || status === 'canceled') return EVENT_STATUS.cancelled;
  if (status === 'postponed') return EVENT_STATUS.postponed;
  if (status === 'rescheduled') return EVENT_STATUS.rescheduled;
  return EVENT_STATUS.scheduled;
}

/** Value for the race page `data-date-status` attribute the dist check reads. */
export function publishedDateStatus({ isEstimated = false, dateStatus } = {}) {
  if (isEstimated || normalizedDateStatus(dateStatus) === 'estimated') return 'estimated';
  const status = normalizedDateStatus(dateStatus);
  if (status === 'cancelled' || status === 'canceled') return 'cancelled';
  if (status === 'postponed') return 'postponed';
  if (status === 'rescheduled') return 'rescheduled';
  return 'confirmed';
}

function organizerImageUrls(images) {
  const urls = [];
  for (const image of images ?? []) {
    const url = httpUrl(image);
    if (!url) continue;
    if (url.includes('/common_images/')) continue;
    urls.push(url);
  }
  return urls;
}

function offerUrl(registrationUrl) {
  return httpUrl(registrationUrl);
}

/**
 * Offers come only from a parsed price or a registration URL. A closed registration,
 * a past edition, or a cancelled/postponed status publishes none: InStock would be a claim
 * the page cannot support. Price text that is not a short numeric range is ignored.
 */
export function buildEventOffers({
  eventStatus,
  isPast = false,
  priceTiers = [],
  priceRange,
  registrationUrl,
  registrationCloseIso,
  currency,
  todayIso,
  listedSinceIso,
}) {
  if (isPast) return undefined;
  if (eventStatus !== EVENT_STATUS.scheduled && eventStatus !== EVENT_STATUS.rescheduled) return undefined;
  if (registrationCloseIso && todayIso && registrationCloseIso < todayIso) return undefined;

  const url = offerUrl(registrationUrl);
  const tierOffers = [];
  for (const group of priceTiers ?? []) {
    let previousDeadline;
    for (const tier of group?.tiers ?? []) {
      const amount = parsePriceAmount(tier?.price);
      const validFrom = previousDeadline
        ? new Date(Date.parse(`${previousDeadline}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
        : listedSinceIso;
      if (tier?.deadlineIso) previousDeadline = tier.deadlineIso;
      if (amount == null) continue;
      if (tier?.deadlineIso && todayIso && tier.deadlineIso < todayIso) continue;
      const from = validFrom && todayIso && validFrom <= todayIso
        ? validFrom
        : listedSinceIso && todayIso && listedSinceIso <= todayIso
          ? listedSinceIso
          : todayIso;
      tierOffers.push({
        '@type': 'Offer',
        name: [group.distance, tier.description].filter(Boolean).join(', ') || undefined,
        price: amount,
        priceCurrency: currency,
        availability: 'https://schema.org/InStock',
        url,
        validFrom: from || undefined,
        validThrough: tier.deadlineIso || undefined,
      });
    }
  }
  if (tierOffers.length > 0) return tierOffers;

  const range = parsePriceRange(priceRange);
  if (range && currency) {
    return [{
      '@type': 'Offer',
      price: range.low,
      priceCurrency: currency,
      availability: 'https://schema.org/InStock',
      url,
    }];
  }

  if (url) return [{ '@type': 'Offer', url }];
  return undefined;
}

/**
 * Returns null when the page must not emit an Event: estimated dates, or a confirmed
 * edition with no parseable start date (Google requires startDate).
 */
export function buildEventSchema(input) {
  const {
    name,
    description,
    startIso,
    endIso,
    startTime,
    isEstimated = false,
    isPast = false,
    dateStatus,
    locationName,
    locality,
    region,
    countryCode,
    latitude,
    longitude,
    images = [],
    organizerName,
    organizerUrl,
    priceTiers = [],
    priceRange,
    registrationUrl,
    registrationCloseIso,
    currency,
    listedSinceIso,
    todayIso,
    url,
  } = input;

  const eventStatus = eventStatusFor({ isEstimated, dateStatus });
  if (!eventStatus) return null;

  const isoStart = ISO_DATE.test(String(startIso ?? '')) ? startIso : undefined;
  if (!isoStart) return null;
  const isoEnd = ISO_DATE.test(String(endIso ?? '')) ? endIso : isoStart;
  const time = isoEnd === isoStart ? startTimeToIso(startTime) : null;
  const geo = validCoordinate(latitude, longitude);
  const schemaImages = organizerImageUrls(images);

  const address =
    locality || region || countryCode
      ? {
          '@type': 'PostalAddress',
          addressLocality: locality || undefined,
          addressRegion: region || undefined,
          addressCountry: countryCode || undefined,
        }
      : undefined;

  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name,
    description: description ? truncateAtWord(description, 600) : undefined,
    startDate: time ? `${isoStart}T${time}` : isoStart,
    endDate: time && isoEnd === isoStart ? undefined : isoEnd,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus,
    image: schemaImages.length > 0 ? schemaImages : undefined,
    location: {
      '@type': 'Place',
      name: locationName || locality || region || undefined,
      address,
      geo: geo ? { '@type': 'GeoCoordinates', ...geo } : undefined,
    },
    organizer: organizerName
      ? { '@type': 'Organization', name: organizerName, url: httpUrl(organizerUrl) }
      : undefined,
    offers: buildEventOffers({
      eventStatus,
      isPast,
      priceTiers,
      priceRange,
      registrationUrl,
      registrationCloseIso,
      currency,
      todayIso,
      listedSinceIso,
    }),
    url,
  };
}
