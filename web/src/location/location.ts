import { useCallback, useEffect, useRef, useState } from 'react';
import { getDeliveryCity } from './cityDirectory';

// Rounded GeoNames city centres (IDs 551487, 524901, 498817; geonames.org, CC BY).
// Each radius bounds the automatic match. Manual selection uses the full directory.
const zones = [
  { city: 'kazan', lat: 55.789, lon: 49.122, radiusKm: 20 },
  { city: 'moscow', lat: 55.752, lon: 37.618, radiusKm: 25 },
  { city: 'saint-petersburg', lat: 59.939, lon: 30.314, radiusKm: 25 },
];
const cityKey = 'goulash.delivery-city';
const attemptKey = 'goulash.location-attempt';

type Source = 'initial' | 'auto' | 'manual' | 'storage';
type Status = 'idle' | 'detecting' | 'detected' | 'denied' | 'unavailable' | 'timeout' | 'outside' | 'imprecise' | 'insecure';
type Selection = { city: string; source: Source; revision: number };

function storedCity() {
  try {
    const saved = localStorage.getItem(cityKey);
    return saved ? getDeliveryCity(saved)?.id ?? '' : '';
  } catch { return ''; }
}

function lastAttempt(): Status {
  try {
    const value = sessionStorage.getItem(attemptKey);
    switch (value) {
      case 'denied': case 'unavailable': case 'timeout': case 'outside': case 'imprecise': case 'insecure':
        return value;
      // The visitor may have reloaded while the permission prompt was open.
      case 'detecting': return 'unavailable';
      default: return 'idle';
    }
  } catch { return 'idle'; }
}

function saveAttempt(status: Status) {
  try { sessionStorage.setItem(attemptKey, status); } catch { /* The in-memory choice still works. */ }
}

function matchCity({ latitude, longitude, accuracy }: GeolocationCoordinates) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(accuracy) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0 || accuracy > 10000) {
    return { status: 'imprecise' as const };
  }
  for (const zone of zones) {
    // At city scale the local tangent-plane approximation is sufficient for a tariff zone.
    const kmNorth = 111.2 * (latitude - zone.lat);
    const kmEast = 111.2 * (longitude - zone.lon) * Math.cos(zone.lat * Math.PI / 180);
    if (Math.hypot(kmNorth, kmEast) + accuracy / 1000 <= zone.radiusKm) {
      return { status: 'detected' as const, city: zone.city };
    }
  }
  return { status: 'outside' as const };
}

export function useDeliveryLocation(allowAutoDetect = true) {
  const [selection, setSelection] = useState<Selection>(() => ({ city: storedCity(), source: 'initial', revision: 0 }));
  const [status, setStatus] = useState<Status>(lastAttempt);
  const requestId = useRef(0);

  const accept = useCallback((city: string, source: Source, next: Status = 'idle') => {
    requestId.current++;
    if (source !== 'storage') {
      try { localStorage.setItem(cityKey, city); } catch { /* Use this choice for the current page. */ }
    }
    saveAttempt(next);
    setStatus(next);
    setSelection(previous => ({ city, source, revision: previous.revision + 1 }));
  }, []);

  const detect = useCallback((source: 'auto' | 'manual') => {
    const id = ++requestId.current;
    function report(result: Status) {
      if (requestId.current === id) { setStatus(result); saveAttempt(result); }
    }
    if (!window.isSecureContext) { report('insecure'); return; }
    if (!navigator.geolocation) { report('unavailable'); return; }
    report('detecting');
    try {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        if (requestId.current !== id) return;
        // A choice from another tab may already be stored while its storage event is queued.
        const existing = source === 'auto' && storedCity();
        if (existing) { accept(existing, 'storage'); return; }
        const result = matchCity(coords);
        if (result.city) accept(result.city, source, 'detected');
        else report(result.status);
      }, error => report(error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    } catch { report('unavailable'); }
  }, [accept]);

  useEffect(() => {
    if (!allowAutoDetect || selection.city || status !== 'idle') return;
    // Let StrictMode cancel setup before requesting browser permission.
    const initialRequest = requestId.current;
    const timer = window.setTimeout(() => {
      if (requestId.current === initialRequest && !storedCity() && lastAttempt() === 'idle') detect('auto');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [allowAutoDetect, detect, selection.city, status]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if ((event.key === cityKey || event.key === null) && event.storageArea === window.localStorage) {
        accept(storedCity(), 'storage');
      }
    }
    window.addEventListener('storage', sync);
    return () => {
      requestId.current = requestId.current + 1;
      window.removeEventListener('storage', sync);
    };
  }, [accept]);

  return { city: selection.city, selection, status, choose: (city: string) => accept(city, 'manual'), retry: () => detect('manual') };
}
