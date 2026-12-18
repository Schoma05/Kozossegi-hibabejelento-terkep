'use strict';
/** Kíméletes, szerveroldali címkeresés a nyilvános Nominatim szolgáltatáshoz. */
const BASE_URL = 'https://nominatim.openstreetmap.org/search';
const MIN_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE = 256;

class GeocodeError extends Error {
  constructor(message, status = 503) { super(message); this.status = status; }
}
function validateAddress(input) {
  const address = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
  if (address.length < 4 || address.length > 200) {
    throw new GeocodeError('Adj meg legalább 4, legfeljebb 200 karakteres címet.', 400);
  }
  return address;
}
function createGeocoder({ fetchFn = (...args) => fetch(...args), clock = () => Date.now(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const cache = new Map();
  let queue = Promise.resolve();
  let waiting = 0;
  let lastStarted = 0;

  async function search(query) {
    const address = validateAddress(query);
    const key = address.toLocaleLowerCase('hu-HU');
    const cached = cache.get(key);
    if (cached && clock() - cached.time < CACHE_TTL_MS) return cached.result;
    if (waiting >= 6) throw new GeocodeError('Túl sok egyidejű címkeresés. Próbáld újra később.', 429);

    // Minden felhasználó összes külső lekérdezése sorba kerül (max. 1/s).
    waiting++;
    const predecessor = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    try {
      await predecessor;
      const secondCached = cache.get(key);
      if (secondCached && clock() - secondCached.time < CACHE_TTL_MS) return secondCached.result;
      const wait = Math.max(0, MIN_INTERVAL_MS - (clock() - lastStarted));
      if (wait) await sleep(wait);
      lastStarted = clock();
      const uri = new URL(BASE_URL);
      uri.searchParams.set('q', address);
      uri.searchParams.set('format', 'jsonv2');
      uri.searchParams.set('limit', '1');
      uri.searchParams.set('accept-language', 'hu');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      let response;
      try {
        response = await fetchFn(uri.toString(), {
          headers: {
            'User-Agent': 'VarosFigyelo-K2/2.0 (contact: ' + (process.env.PUBLIC_CONTACT_EMAIL || 'set-PUBLIC_CONTACT_EMAIL') + ')',
            'Accept': 'application/json',
            'Accept-Language': 'hu'
          },
          signal: controller.signal
        });
      } catch {
        throw new GeocodeError('A címkereső szolgáltatás most nem elérhető. Ellenőrizd az internetkapcsolatot.');
      } finally { clearTimeout(timeout); }
      if (!response.ok) {
        if (response.status === 429) throw new GeocodeError('A címkereső átmenetileg túlterhelt. Próbáld újra később.', 503);
        throw new GeocodeError('A címkereső szolgáltatás hibát jelzett.');
      }
      let items;
      try { items = await response.json(); } catch { throw new GeocodeError('Nem sikerült feldolgozni a címkeresés válaszát.'); }
      const first = Array.isArray(items) ? items[0] : null;
      const lat = Number(first?.lat), lng = Number(first?.lon);
      const result = first && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        ? { lat, lng, address: String(first.display_name || address).slice(0, 300) }
        : null;
      if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
      cache.set(key, { result, time: clock() });
      return result;
    } finally {
      waiting--;
      release();
    }
  }
  return { search };
}
module.exports = { createGeocoder, validateAddress, GeocodeError };
