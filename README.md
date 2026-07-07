# Afterglow

**Will tonight's sunset be worth it?**

Afterglow grades tonight's sunset (and tomorrow's sunrise, and the whole week)
from **A+ to F** for any place on Earth, tells you *why* in plain language, and
counts down to golden hour. The page itself renders the sky it is predicting:
an A+ evening paints the screen in molten purples and golds, an F goes flat grey.

**Live:** https://suleman-asif-rath.github.io/afterglow/

## Why this exists

Sunset quality is not luck. It is mostly cloud structure: high cirrus acts as a
canvas that catches red light after the sun dips below the horizon, while low
cloud sits in the light path and blocks the show. Humidity, visibility and
aerosols do the rest. All of that is in free weather forecasts, but no everyday
tool turns it into an answer a person can read in five seconds. Afterglow does.

## How to use it

1. Open the page.
2. Tap **Grade my sky** (or type any city).
3. Read the grade. That's it.

Toggle **Sunrise** if you're a morning person. Scroll the strip for the next
seven days. Tap the location chip to check somewhere else.

## How the score works

At the exact minute of sunset or sunrise (computed in-browser with standard
NOAA solar math), Afterglow samples the hourly forecast and scores it:

| Signal | Effect |
|---|---|
| High cloud (cirrus) | Bell-curve bonus, best around 40% coverage |
| Mid cloud | Small texture bonus in moderation |
| Low cloud | Penalty; it blocks light from reaching the sky above you |
| Low + mid overcast | Hard cap: nothing gets through |
| Humidity | Penalty when muggy, bonus when dry and crisp |
| Visibility | Bonus above 30 km, penalty in haze |
| Aerosol optical depth | Bonus in the sweet spot that scatters deep reds, penalty when smoky |

The 0 to 99 score maps to letter grades (A+ at 88 and up) and a one-line verdict.

## Stack and principles

- Vanilla HTML/CSS/JS. No framework, no build step, nothing to break.
- **$0 forever:** [Open-Meteo](https://open-meteo.com/) forecast, air quality
  and geocoding APIs (keyless, CORS-enabled, free for non-commercial use) plus
  BigDataCloud's keyless reverse-geocode client API. Hosted on GitHub Pages.
- **Private by design:** no accounts, no analytics, no server. Your location is
  used in your browser only and remembered in your own localStorage.
- **Fails soft:** offline or API down shows your last forecast with a notice;
  denied location falls back to city search; polar day and night are handled;
  a service worker keeps the shell loading offline.

## Run locally

Any static server works:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## License

MIT. Forecast data by Open-Meteo (CC BY 4.0).
