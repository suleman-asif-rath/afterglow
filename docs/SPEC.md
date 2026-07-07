# Afterglow — Spec & Implementation Plan

## The problem

Everyone has walked outside for a sunset that turned out to be a dud, or missed a
spectacular one because they didn't know it was coming. Weather apps tell you
temperature and rain; none of them answer the question people actually ask on a
clear-ish evening: **"Is tonight's sunset going to be worth it?"**

Sunset quality is predictable. It depends on cloud structure (high cirrus is a
canvas for color, low cloud blocks the light path), humidity, visibility, and
aerosols. All of that data is free. Nobody has packaged it into something a
normal person can read in five seconds.

## The product

A single-page, fully client-side web app that grades tonight's sunset (and
sunrise, and the next 7 days) from A+ to F for any place on Earth, explains the
grade in plain language, and paints the whole page in the sky it is predicting.

- Zero signup, zero instructions: open it, allow location (or type a city), get a grade.
- The page background IS the forecast: an A+ evening renders molten purples and
  golds; an F renders flat grey. The design carries the information.
- Countdown to the event, golden-hour window, and short "why" chips
  ("High cirrus at 45% — a good canvas for color").

## Constraints honored

- $0 forever: Open-Meteo forecast + air-quality + geocoding APIs (keyless,
  CORS-enabled, free for non-commercial use), BigDataCloud reverse-geocode
  client API (keyless, free). Static hosting on GitHub Pages.
- No secrets, no accounts, no analytics. Location is used in-browser only and
  cached in localStorage on the user's own device.
- Failure handling: cached last forecast when offline/API down, friendly error
  states, search fallback when geolocation is denied, polar day/night handled.

## Architecture

Vanilla HTML/CSS/JS, no build step (nothing to break, instant loads).

- `js/app.js`
  - **Solar engine** — NOAA/Astronomy-Answers algorithm computing sunset,
    sunrise, and golden-hour times from lat/lng. Pure math, no API.
  - **Scoring engine** — 0–100 score from hourly forecast at the event hour:
    high-cloud bell curve (peak ≈ 42% coverage), mid-cloud minor bonus,
    low-cloud penalty, humidity haze penalty, visibility bonus, aerosol
    optical depth band bonus (from air-quality API, when available).
  - **UI state machine** — welcome → loading → ready | error, plus a
    sunset/sunrise toggle and a 7-day outlook strip.
- `css/style.css` — score-driven sky palettes, sun glow, grain, horizon
  silhouette, Fraunces display type over a system sans.
- `sw.js` — tiny service worker, cache-first app shell for offline loads.

## Plan

1. Static shell: layout, sky layers, typography, states.
2. Solar + scoring engines with sanity tests.
3. API integration: geolocation, city search, forecast, air quality, caching.
4. Failure modes, service worker, meta/OG polish.
5. Skeptical self-test in a real browser (desktop + mobile viewport), fix, ship.
