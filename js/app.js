/* ============================================================
   Afterglow — sunset & sunrise quality forecasts.
   100% client-side. Keyless APIs: Open-Meteo (forecast, air
   quality, geocoding) + BigDataCloud (reverse geocode).
   ============================================================ */

(() => {
  "use strict";

  /* ----------------------------------------------------------
     Solar engine — sunrise/sunset/golden hour from lat/lng.
     Based on the standard astronomical algorithms (Astronomy
     Answers / NOAA), accurate to ~1 minute.
     ---------------------------------------------------------- */

  const RAD = Math.PI / 180;
  const DAY_MS = 864e5;
  const J1970 = 2440588, J2000 = 2451545;
  const OBLIQUITY = RAD * 23.4397;

  const toJulian = (date) => date.valueOf() / DAY_MS - 0.5 + J1970;
  const fromJulian = (j) => new Date((j + 0.5 - J1970) * DAY_MS);
  const toDays = (date) => toJulian(date) - J2000;

  const solarMeanAnomaly = (d) => RAD * (357.5291 + 0.98560028 * d);

  function eclipticLongitude(M) {
    const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const P = RAD * 102.9372; // perihelion of the Earth
    return M + C + P + Math.PI;
  }

  const declination = (l) => Math.asin(Math.sin(l) * Math.sin(OBLIQUITY));

  const julianCycle = (d, lw) => Math.round(d - 0.0009 - lw / (2 * Math.PI));
  const approxTransit = (Ht, lw, n) => 0.0009 + (Ht + lw) / (2 * Math.PI) + n;
  const solarTransitJ = (ds, M, L) => J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);

  function hourAngle(h, phi, dec) {
    const cosH = (Math.sin(h) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    return Math.acos(cosH); // NaN above/below polar limits — handled by callers
  }

  /**
   * Sun events for the solar day nearest `date` at lat/lng.
   * Returns Dates (or null when the sun never crosses the horizon).
   */
  function sunTimes(date, lat, lng) {
    const lw = RAD * -lng, phi = RAD * lat;
    const d = toDays(date);
    const n = julianCycle(d, lw);
    const ds = approxTransit(0, lw, n);
    const M = solarMeanAnomaly(ds);
    const L = eclipticLongitude(M);
    const dec = declination(L);
    const Jnoon = solarTransitJ(ds, M, L);

    const cross = (angleDeg) => {
      const w = hourAngle(angleDeg * RAD, phi, dec);
      if (Number.isNaN(w)) return null;
      return solarTransitJ(approxTransit(w, lw, n), M, L);
    };

    const Jset = cross(-0.833);          // sunset (refraction-corrected)
    const Jgold = cross(6);              // sun at +6° — evening golden hour start

    if (Jset == null) return { sunrise: null, sunset: null, goldenStart: null, goldenEnd: null };

    const Jrise = Jnoon - (Jset - Jnoon);
    const goldenStart = Jgold != null ? fromJulian(Jgold) : null;                 // evening
    const goldenEnd = Jgold != null ? fromJulian(Jnoon - (Jgold - Jnoon)) : null; // morning
    return {
      sunrise: fromJulian(Jrise),
      sunset: fromJulian(Jset),
      goldenStart,
      goldenEnd,
    };
  }

  /* ----------------------------------------------------------
     Scoring engine — how photogenic will the light be?
     Inputs are forecast values at the event hour.
     ---------------------------------------------------------- */

  const gauss = (x, mu, s) => Math.exp(-((x - mu) ** 2) / (2 * s * s));

  function scoreSky(m) {
    const low = m.low ?? 0, mid = m.mid ?? 0, high = m.high ?? 0;
    let score = 25; // a totally clear sky: pleasant, rarely spectacular

    // High cloud is the canvas — best around 40% coverage.
    score += 48 * gauss(high, 42, 24);
    // Mid-level cloud adds texture in moderation.
    score += 16 * gauss(mid, 35, 22);
    // Low cloud sits in the light path and blocks the show.
    if (low > 15) score -= 0.75 * (low - 15);
    // Full low+mid overcast: nothing gets through.
    if (low > 85 && mid > 70) score = Math.min(score, 10);

    if (m.rh != null) {
      if (m.rh > 65) score -= Math.min(14, (m.rh - 65) * 0.4);
      else if (m.rh < 40) score += 5;
    }
    if (m.vis != null) {
      if (m.vis >= 30000) score += 6;
      else if (m.vis < 10000) score -= Math.min(12, (10000 - m.vis) / 800);
    }
    if (m.aod != null) {
      if (m.aod >= 0.06 && m.aod <= 0.3) score += 7;      // enough particles to scatter reds
      else if (m.aod > 0.5) score -= Math.min(12, (m.aod - 0.5) * 25);
    }
    return Math.max(2, Math.min(99, Math.round(score)));
  }

  function reasonsFor(m) {
    const out = [];
    const low = m.low ?? 0, mid = m.mid ?? 0, high = m.high ?? 0;
    const pct = (v) => `${Math.round(v)}%`;

    if (high >= 20 && high <= 70) out.push(`High cloud at ${pct(high)}: a good canvas for color`);
    else if (high > 80) out.push(`High cloud is nearly solid (${pct(high)}), so light may stay flat`);
    else if (high < 12 && mid < 12 && low < 12) out.push("Nearly clear sky: clean light, not much drama");
    else if (high < 20) out.push(high < 1 ? "No high cloud to catch the color" : `Little high cloud (${pct(high)}) to catch the color`);

    if (low > 40) out.push(`Low cloud at ${pct(low)} could block the horizon`);
    if (mid >= 20 && mid <= 60) out.push(`Mid-level cloud at ${pct(mid)} adds texture`);

    if (m.rh != null) {
      if (m.rh > 75) out.push(`Humid air (${pct(m.rh)}) tends to wash out the palette`);
      else if (m.rh < 35) out.push("Dry air, so colors stay crisp");
    }
    if (m.vis != null) {
      if (m.vis >= 30000) out.push(`Excellent visibility (${Math.round(m.vis / 1000)} km)`);
      else if (m.vis < 8000) out.push(`Hazy: visibility around ${Math.max(1, Math.round(m.vis / 1000))} km`);
    }
    if (m.aod != null) {
      if (m.aod >= 0.06 && m.aod <= 0.3) out.push("Just enough aerosols to scatter deep reds");
      else if (m.aod > 0.5) out.push("Heavy aerosol haze will mute the show");
    }
    return out.slice(0, 4);
  }

  const GRADES = [
    [88, "A+"], [76, "A"], [66, "B+"], [56, "B"],
    [47, "C+"], [38, "C"], [26, "D"], [-1, "F"],
  ];
  const gradeFor = (score) => GRADES.find(([min]) => score >= min)[1];

  function verdictFor(score) {
    if (score >= 88) return "Drop everything. This could be the one.";
    if (score >= 76) return "Set an alarm. It should be special.";
    if (score >= 66) return "Worth stepping outside for.";
    if (score >= 56) return "A decent show, if you're out anyway.";
    if (score >= 47) return "Might surprise you. No promises.";
    if (score >= 38) return "Probably ordinary.";
    if (score >= 26) return "Not much to see out there.";
    return "Save the walk. The sky is taking the night off.";
  }

  /* ----------------------------------------------------------
     Palettes — the page renders the sky it is predicting.
     ---------------------------------------------------------- */

  const PALETTES = {
    epic:  { stops: ["#0b1026", "#4a1942", "#a92e64", "#ff6d3f", "#ffc94d"], glow: "#ffd98a", glowAlpha: 0.9 },
    great: { stops: ["#141a33", "#3f2c50", "#7c4460", "#d4764e", "#ffb36b"], glow: "#ffcf8a", glowAlpha: 0.8 },
    fair:  { stops: ["#1a2233", "#3a3c52", "#6f5f6e", "#b98d7a", "#ecd0ac"], glow: "#f2d9b0", glowAlpha: 0.6 },
    dull:  { stops: ["#222833", "#2f3642", "#47505c", "#68727e", "#8f99a4"], glow: "#c3ccd5", glowAlpha: 0.3 },
  };
  const tierFor = (score) => score >= 76 ? "epic" : score >= 56 ? "great" : score >= 38 ? "fair" : "dull";

  /* ----------------------------------------------------------
     APIs — all keyless, all free.
     ---------------------------------------------------------- */

  const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
  const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
  const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
  const REVERSE_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client";

  async function fetchJson(url, timeoutMs = 12000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function fetchForecast(lat, lon) {
    const q = new URLSearchParams({
      latitude: lat.toFixed(4),
      longitude: lon.toFixed(4),
      hourly: "cloud_cover_low,cloud_cover_mid,cloud_cover_high,relative_humidity_2m,visibility",
      forecast_days: "10",
      timeformat: "unixtime",
      timezone: "auto",
    });
    return fetchJson(`${FORECAST_URL}?${q}`);
  }

  function fetchAir(lat, lon) {
    const q = new URLSearchParams({
      latitude: lat.toFixed(4),
      longitude: lon.toFixed(4),
      hourly: "aerosol_optical_depth",
      forecast_days: "7",
      timeformat: "unixtime",
      timezone: "auto",
    });
    return fetchJson(`${AIR_URL}?${q}`);
  }

  async function reverseGeocode(lat, lon) {
    try {
      const j = await fetchJson(`${REVERSE_URL}?latitude=${lat}&longitude=${lon}&localityLanguage=en`, 6000);
      return j.city || j.locality || j.principalSubdivision || j.countryName || "Your location";
    } catch {
      return "Your location";
    }
  }

  /** Linear interpolation of an hourly series at time t (Date). */
  function hourlyAt(hourly, key, t) {
    const times = hourly && hourly.time;
    const vals = hourly && hourly[key];
    if (!times || !vals || !times.length) return null;
    const ts = t.getTime() / 1000;
    if (ts < times[0] - 5400 || ts > times[times.length - 1] + 5400) return null;
    let i = times.findIndex((x) => x > ts);
    if (i === -1) i = times.length;
    const i0 = Math.max(0, i - 1), i1 = Math.min(times.length - 1, i);
    const a = vals[i0], b = vals[i1];
    if (a == null && b == null) return null;
    if (a == null || i0 === i1) return b ?? a;
    if (b == null) return a;
    const f = (ts - times[i0]) / (times[i1] - times[i0]);
    return a + (b - a) * f;
  }

  /* ----------------------------------------------------------
     Local persistence — device-only, no server.
     ---------------------------------------------------------- */

  const LS_PLACE = "afterglow:place";
  const LS_DATA = "afterglow:data";
  const CACHE_MAX_AGE = 12 * 3600 * 1000;

  const store = {
    get(key) {
      try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    set(key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* private mode */ }
    },
  };

  /* ----------------------------------------------------------
     UI
     ---------------------------------------------------------- */

  const $ = (id) => document.getElementById(id);
  const els = {
    body: document.body,
    skyA: $("sky-a"), skyB: $("sky-b"), glow: $("sun-glow"),
    chip: $("location-chip"), chipName: $("location-name"),
    geolocate: $("btn-geolocate"), search: $("city-search"), results: $("search-results"),
    geoError: $("geo-error"),
    loadingText: $("loading-text"),
    tabs: [$("tab-sunset"), $("tab-sunrise")],
    when: $("event-when"), grade: $("grade"), verdict: $("verdict"),
    countdown: $("countdown"), why: $("why"), week: $("week"), stale: $("stale-note"),
    errorText: $("error-text"), retry: $("btn-retry"), errorSearch: $("btn-error-search"),
  };

  const state = {
    place: null,      // {name, lat, lon}
    data: null,       // {place, forecast, air, fetchedAt}
    event: "sunset",  // 'sunset' | 'sunrise'
    stale: false,
    activeSky: "a",
    ticker: null,
  };

  function setPanel(name) {
    els.body.dataset.state = name;
    for (const p of ["welcome", "loading", "ready", "error"]) {
      const el = $(`panel-${p}`);
      el.hidden = p !== name;
    }
    els.chip.hidden = !(name === "ready" && state.place);
  }

  function setPalette(tier) {
    const p = PALETTES[tier];
    const grad = `linear-gradient(to bottom, ${p.stops[0]} 0%, ${p.stops[1]} 34%, ${p.stops[2]} 58%, ${p.stops[3]} 78%, ${p.stops[4]} 100%)`;
    const incoming = state.activeSky === "a" ? els.skyB : els.skyA;
    const outgoing = state.activeSky === "a" ? els.skyA : els.skyB;
    incoming.style.background = grad;
    incoming.style.opacity = "1";
    outgoing.style.opacity = "0";
    state.activeSky = state.activeSky === "a" ? "b" : "a";
    const root = document.documentElement.style;
    p.stops.forEach((c, i) => root.setProperty(`--c${i + 1}`, c));
    root.setProperty("--glow", p.glow);
    els.glow.style.opacity = String(p.glowAlpha);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = p.stops[0];
  }

  /* ---------- time formatting in the location's timezone ---------- */

  function fmtTime(date, tz) {
    try {
      return new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", timeZone: tz }).format(date);
    } catch {
      return new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(date);
    }
  }
  function fmtDow(date, tz, style = "short") {
    try {
      return new Intl.DateTimeFormat("en", { weekday: style, timeZone: tz }).format(date);
    } catch {
      return new Intl.DateTimeFormat("en", { weekday: style }).format(date);
    }
  }
  function dayKey(date, tz) {
    try {
      return new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: tz }).format(date);
    } catch {
      return date.toDateString();
    }
  }

  /* ---------- event model ---------- */

  const GRACE_MS = 30 * 60 * 1000; // an event still "counts" for 30 min after it happens

  function nextEvent(type, lat, lon, from = new Date()) {
    for (let k = 0; k < 3; k++) {
      const t = sunTimes(new Date(from.getTime() + k * DAY_MS), lat, lon);
      const ev = t[type === "sunset" ? "sunset" : "sunrise"];
      if (ev && ev.getTime() > from.getTime() - GRACE_MS) {
        return { time: ev, golden: type === "sunset" ? t.goldenStart : t.goldenEnd };
      }
    }
    return null; // polar day or night
  }

  function metricsAt(data, t) {
    const h = data.forecast.hourly;
    return {
      low: hourlyAt(h, "cloud_cover_low", t),
      mid: hourlyAt(h, "cloud_cover_mid", t),
      high: hourlyAt(h, "cloud_cover_high", t),
      rh: hourlyAt(h, "relative_humidity_2m", t),
      vis: hourlyAt(h, "visibility", t),
      aod: data.air ? hourlyAt(data.air.hourly, "aerosol_optical_depth", t) : null,
    };
  }

  /* ---------- rendering ---------- */

  function render() {
    const { data } = state;
    if (!data) return;
    const { lat, lon } = data.place;
    const tz = data.forecast.timezone;
    const now = new Date();

    const ev = nextEvent(state.event, lat, lon, now);
    if (!ev) {
      renderPolar(tz);
      return;
    }

    const m = metricsAt(data, ev.time);
    if (m.low == null && m.mid == null && m.high == null) {
      showError("The forecast for this spot came back empty. Try again in a moment.");
      return;
    }

    const score = scoreSky(m);
    const grade = gradeFor(score);
    const tier = tierFor(score);

    // Headline
    const todayKey = dayKey(now, tz), evKey = dayKey(ev.time, tz);
    const tomorrowKey = dayKey(new Date(now.getTime() + DAY_MS), tz);
    const dayWord = evKey === todayKey
      ? (state.event === "sunset" ? "Tonight's" : "This morning's")
      : evKey === tomorrowKey
        ? (state.event === "sunset" ? "Tomorrow's" : "Tomorrow's")
        : `${fmtDow(ev.time, tz, "long")}'s`;
    els.when.textContent = `${dayWord} ${state.event} · ${fmtTime(ev.time, tz)}`;

    els.grade.textContent = grade;
    els.verdict.textContent = verdictFor(score);
    renderCountdown(ev, tz);

    els.why.innerHTML = "";
    for (const r of reasonsFor(m)) {
      const li = document.createElement("li");
      li.textContent = r;
      els.why.appendChild(li);
    }

    renderWeek(ev.time, tz);
    setPalette(tier);

    els.stale.hidden = !state.stale;
    if (state.stale) {
      const mins = Math.round((Date.now() - data.fetchedAt) / 60000);
      const age = mins >= 60 ? `${Math.round(mins / 60)} h` : `${mins} min`;
      els.stale.textContent = `Live forecast unreachable right now. Showing data fetched ${age} ago.`;
    }

    setPanel("ready");
    els.chipName.textContent = data.place.name;
    startTicker(ev);
  }

  function renderCountdown(ev, tz) {
    const now = Date.now();
    const diff = ev.time.getTime() - now;
    const golden = ev.golden;

    if (diff <= 0) {
      const dir = state.event === "sunset" ? "west" : "east";
      els.countdown.innerHTML = `<strong>Happening now.</strong> Look ${dir}.`;
      return;
    }
    if (state.event === "sunset" && golden && now >= golden.getTime()) {
      els.countdown.innerHTML = `<strong>Golden hour is on.</strong> Sunset in ${fmtDur(diff)}.`;
      return;
    }
    const goldenBit = state.event === "sunset" && golden
      ? ` · golden light from ${fmtTime(golden, tz)}`
      : "";
    els.countdown.innerHTML = `in <strong>${fmtDur(diff)}</strong>${goldenBit}`;
  }

  function fmtDur(ms) {
    const mins = Math.round(ms / 60000);
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }

  function renderWeek(baseTime, tz) {
    const { data } = state;
    const { lat, lon } = data.place;
    els.week.innerHTML = "";
    const todayKey = dayKey(new Date(), tz);

    for (let k = 0; k < 7; k++) {
      const t = sunTimes(new Date(baseTime.getTime() + k * DAY_MS), lat, lon);
      const evTime = t[state.event === "sunset" ? "sunset" : "sunrise"];
      const tile = document.createElement("div");
      tile.className = "day";
      if (!evTime) {
        tile.innerHTML = `<span class="dow">—</span><span class="mini-grade">·</span><span class="t">no ${state.event}</span>`;
        els.week.appendChild(tile);
        continue;
      }
      const m = metricsAt(data, evTime);
      const hasData = m.low != null || m.mid != null || m.high != null;
      const score = hasData ? scoreSky(m) : null;
      const tier = hasData ? tierFor(score) : "dull";
      const p = PALETTES[tier];
      const isToday = dayKey(evTime, tz) === todayKey;
      if (isToday) tile.classList.add("today");
      const label = isToday
        ? (state.event === "sunset" ? "Tonight" : "Today")
        : fmtDow(evTime, tz);
      tile.innerHTML =
        `<span class="dow">${label}</span>` +
        `<span class="mini-grade">${hasData ? gradeFor(score) : "?"}</span>` +
        `<span class="swatch" style="background:linear-gradient(to right, ${p.stops[2]}, ${p.stops[4]})"></span>` +
        `<span class="t">${fmtTime(evTime, tz)}</span>`;
      els.week.appendChild(tile);
    }
  }

  function renderPolar(tz) {
    els.when.textContent = state.event === "sunset" ? "No sunset here right now" : "No sunrise here right now";
    els.grade.textContent = "☀";
    els.verdict.textContent = "This far from the equator, the sun is skipping the horizon entirely this time of year.";
    els.countdown.textContent = "Polar day or polar night. Check back in a few weeks.";
    els.why.innerHTML = "";
    els.week.innerHTML = "";
    els.stale.hidden = true;
    setPalette("fair");
    setPanel("ready");
    els.chipName.textContent = state.place.name;
  }

  function startTicker(ev) {
    clearInterval(state.ticker);
    state.ticker = setInterval(() => {
      if (els.body.dataset.state !== "ready" || !state.data) return;
      const past = Date.now() - ev.time.getTime();
      if (past > GRACE_MS) render(); // roll over to the next event
      else renderCountdown(ev, state.data.forecast.timezone);
    }, 30000);
  }

  /* ---------- data loading ---------- */

  async function loadPlace(place) {
    state.place = place;
    store.set(LS_PLACE, place);
    els.loadingText.textContent = `Reading the sky over ${place.name}…`;
    setPanel("loading");

    try {
      const [forecast, air] = await Promise.all([
        fetchForecast(place.lat, place.lon),
        fetchAir(place.lat, place.lon).catch(() => null),
      ]);
      state.data = { place, forecast, air, fetchedAt: Date.now() };
      state.stale = false;
      store.set(LS_DATA, state.data);
      render();
    } catch (err) {
      const cached = store.get(LS_DATA);
      const fresh = cached && Date.now() - cached.fetchedAt < CACHE_MAX_AGE;
      const samePlace = cached && Math.abs(cached.place.lat - place.lat) < 0.2 && Math.abs(cached.place.lon - place.lon) < 0.2;
      if (fresh && samePlace) {
        state.data = cached;
        state.stale = true;
        render();
      } else {
        showError(navigator.onLine === false
          ? "You look offline, and there's no saved forecast yet for this spot."
          : "Couldn't reach the forecast service. It happens. Give it another try.");
      }
    }
  }

  function showError(msg) {
    els.errorText.textContent = msg;
    setPanel("error");
  }

  /* ---------- geolocation ---------- */

  function geolocate() {
    if (!navigator.geolocation) {
      showGeoError("Your browser doesn't support location. Search a city instead.");
      return;
    }
    els.loadingText.textContent = "Finding you…";
    setPanel("loading");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        els.loadingText.textContent = "Reading the sky…";
        const name = await reverseGeocode(lat, lon);
        loadPlace({ name, lat, lon });
      },
      () => {
        setPanel("welcome");
        showGeoError("No problem. Type a city instead.");
        els.search.focus();
      },
      { timeout: 12000, maximumAge: 10 * 60 * 1000 }
    );
  }

  function showGeoError(msg) {
    if (!els.geoError) return;
    els.geoError.textContent = msg;
    els.geoError.hidden = false;
  }

  /* ---------- city search ---------- */

  let searchTimer = null;
  let searchResults = [];

  async function runSearch(q) {
    if (q.trim().length < 2) {
      hideResults();
      return;
    }
    try {
      const j = await fetchJson(`${GEOCODE_URL}?${new URLSearchParams({ name: q.trim(), count: "6", language: "en", format: "json" })}`, 8000);
      searchResults = j.results || [];
      els.results.innerHTML = "";
      if (!searchResults.length) {
        els.results.innerHTML = `<li class="no-result">No places found for “${q.trim().replace(/[<>&"]/g, "")}”</li>`;
      } else {
        searchResults.forEach((r, i) => {
          const li = document.createElement("li");
          const btn = document.createElement("button");
          btn.type = "button";
          const region = [r.admin1, r.country].filter(Boolean).join(", ");
          btn.innerHTML = `${escapeHtml(r.name)}<small>${escapeHtml(region)}</small>`;
          btn.addEventListener("click", () => pickResult(i));
          li.appendChild(btn);
          els.results.appendChild(li);
        });
      }
      els.results.hidden = false;
    } catch {
      hideResults();
    }
  }

  const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function pickResult(i) {
    const r = searchResults[i];
    if (!r) return;
    hideResults();
    els.search.value = "";
    const region = r.admin1 && r.admin1 !== r.name ? `, ${r.admin1}` : r.country ? `, ${r.country}` : "";
    loadPlace({ name: `${r.name}${region}`.slice(0, 60), lat: r.latitude, lon: r.longitude });
  }

  function hideResults() {
    els.results.hidden = true;
    els.results.innerHTML = "";
    searchResults = [];
  }

  /* ---------- wiring ---------- */

  function setEvent(type) {
    if (state.event === type) return;
    state.event = type;
    els.tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.event === type)));
    if (state.data) render();
  }

  function init() {
    els.geolocate.addEventListener("click", geolocate);
    els.retry.addEventListener("click", () => state.place ? loadPlace(state.place) : setPanel("welcome"));
    els.errorSearch.addEventListener("click", () => { setPanel("welcome"); els.search.focus(); });
    els.chip.addEventListener("click", () => { setPanel("welcome"); els.search.focus(); });
    els.tabs.forEach((t) => t.addEventListener("click", () => setEvent(t.dataset.event)));

    els.search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runSearch(els.search.value), 300);
    });
    els.search.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && searchResults.length) pickResult(0);
      if (e.key === "Escape") hideResults();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) hideResults();
    });

    // Service worker: offline app shell (best-effort, e.g. skipped on file://)
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    // Returning visitor: jump straight to their sky.
    const saved = store.get(LS_PLACE);
    if (saved && typeof saved.lat === "number" && typeof saved.lon === "number") {
      loadPlace(saved);
    } else {
      setPanel("welcome");
    }
  }

  init();
})();
