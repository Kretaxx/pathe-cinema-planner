# Pathé Cinema Planner

Personal cinema assistant for Pathé Netherlands. Browse the current programme, keep a watchlist, set availability, and generate screening schedules that fit real Pathé showtimes.

This is an unofficial tool. It reads the same public JSON listings that pathe.nl uses, then sends you to Pathé to buy tickets yourself.

## Run

On Windows, double-click `start.bat`. It installs dependencies if needed, starts the planner, and opens [http://127.0.0.1:5173](http://127.0.0.1:5173).

Or from a terminal:

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173).

```bash
npm test
npm run build
```

## What it uses from Pathé

- `/api/shows` for the catalogue, including upcoming titles, classics, and specials
- `/api/show/{slug}` for synopsis, runtime, genres, and ratings
- `/api/cinemas` for locations and coordinates
- `/api/cinema/{cinema}/shows` for which titles play on which days
- `/api/show/{slug}/showtimes/{cinema}/{date}` for exact times and booking links

Each screening includes Pathé’s own `refCmd` booking URL when available, for example `https://s.pathe.nl/en/V0005S68106/booking`. If that link is missing, the planner falls back to the movie page.

Pathé publishes a rolling programme, usually through the following Wednesday. Recalculate after Monday evening, when the next week typically appears.

## Notes

- Watchlist, availability, cinema ranking, locks, and the last schedule are stored in the browser.
- The scheduler stays separate from the UI in `src/scheduler`.
- Requests go through the Vite dev/preview proxy because Pathé does not allow browser CORS from localhost.
