import { useEffect, useMemo, useState } from "react";
import { homeCinemaNotice, reconcileHomeCinemaMovies } from "./lib/cinemas";
import { formatDayTile, formatFullDate, formatLongDate, formatRuntime, toDateKey } from "./lib/dates";
import { ageRatingLabel, formatTags, kindClass, kindLabel, priorityLabel, versionLabel } from "./lib/labels";
import {
  enrichMovies,
  fetchCatalogue,
  fetchCinemas,
  fetchCinemaMatrix,
  fetchWatchlistShowtimes,
  PatheError,
  type ShowtimeFetchProgress,
} from "./pathe/client";
import { generateSchedules, replaceScreening } from "./scheduler/engine";
import { reconcileCatalogueStatuses } from "./store/catalogue";
import { loadState, saveState } from "./store/persist";
import type {
  Cinema,
  CinemaDayMatrix,
  DateException,
  Movie,
  PlannedTicket,
  PlannerState,
  Priority,
  Screening,
  TimeWindow,
  WatchlistItem,
  Weekday,
} from "./types";
import { WEEKDAY_LABELS, startOfWeekMonday } from "./lib/dates";

type Section = "discover" | "watchlist" | "planned" | "availability" | "schedule" | "settings";
type DiscoverFilter = "all" | "now" | "upcoming" | "classic" | "special";
type StatusFilter = "all" | "undecided" | "seen" | "planned" | "watchlist" | "hidden";
type SortKey = "title" | "release" | "runtime" | "screenings";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "discover", label: "Discover" },
  { id: "watchlist", label: "My Watchlist" },
  { id: "planned", label: "Planned" },
  { id: "availability", label: "My Availability" },
  { id: "schedule", label: "My Schedule" },
  { id: "settings", label: "Settings" },
];

function byReleaseDate(a: Movie, b: Movie): number {
  if (!a.releaseDate && !b.releaseDate) return a.title.localeCompare(b.title);
  if (!a.releaseDate) return 1;
  if (!b.releaseDate) return -1;
  return a.releaseDate.localeCompare(b.releaseDate) || a.title.localeCompare(b.title);
}

function DateRuleEditor({
  label,
  dates,
  onChange,
}: {
  label: string;
  dates: string[];
  onChange: (dates: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  return (
    <div className="date-rule">
      <span>{label}</span>
      <div className="date-rule-add">
        <input type="date" value={draft} onChange={(event) => setDraft(event.target.value)} />
        <button
          type="button"
          className="ghost-btn"
          disabled={!draft || dates.includes(draft)}
          onClick={() => {
            onChange([...dates, draft].sort());
            setDraft("");
          }}
        >
          Add
        </button>
      </div>
      {dates.length > 0 && (
        <div className="date-chips">
          {dates.map((date) => (
            <button key={date} type="button" className="date-chip" onClick={() => onChange(dates.filter((item) => item !== date))}>
              {formatLongDate(date)} ×
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function WatchlistShowings({
  movieTitle,
  screenings,
  excludedIds,
  blockedDates,
  cinemaBySlug,
  loading,
  onGoing,
  onNotGoing,
  onMakeAvailable,
  onToggleDay,
  pickMode = false,
  selectedTicket = null,
  defaultOpen = false,
  compact = false,
  onPick,
}: {
  movieTitle: string;
  screenings: Screening[];
  excludedIds: string[];
  blockedDates: string[];
  cinemaBySlug: Map<string, Cinema>;
  loading: boolean;
  onGoing: (screening: Screening) => void;
  onNotGoing: (screening: Screening) => void;
  onMakeAvailable: (screening: Screening) => void;
  onToggleDay: (date: string) => void;
  pickMode?: boolean;
  selectedTicket?: PlannedTicket | null;
  defaultOpen?: boolean;
  compact?: boolean;
  onPick?: (screening: Screening) => void;
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const [selectedDate, setSelectedDate] = useState("");
  const [pending, setPending] = useState<Screening | null>(null);
  const dates = [...new Set(screenings.map((screening) => screening.date))];
  const dateChosen = dates.includes(selectedDate);
  const activeDate = dateChosen ? selectedDate : pickMode ? "" : dates[0] || "";
  const showDateTiles = !pickMode || !dateChosen;
  const showDayTimes = Boolean(activeDate) && (!pickMode || dateChosen);
  const openCount = screenings.filter(
    (screening) => !excludedIds.includes(screening.id) && !blockedDates.includes(screening.date),
  ).length;
  const dayBlocked = blockedDates.includes(activeDate);
  const dayScreenings = screenings.filter((screening) => screening.date === activeDate);
  const cinemasForDay = [...new Set(dayScreenings.map((screening) => screening.cinemaSlug))];

  useEffect(() => {
    if (!pending) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPending(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending]);

  function toggleOpen() {
    setOpen((current) => {
      const next = !current;
      if (next && pickMode) setSelectedDate("");
      return next;
    });
  }

  return (
    <div className="screening-block">
      {compact && !open ? (
        screenings.length > 0 || loading ? (
          <button type="button" className="ghost-btn" onClick={toggleOpen}>
            {selectedTicket ? "Change showing" : "Pick showing"}
          </button>
        ) : null
      ) : (
        <button type="button" className="screening-toggle" onClick={toggleOpen}>
          <span>
            <strong>Showings</strong>
            <em>
              {loading && !screenings.length
                ? "Loading times…"
                : screenings.length
                  ? `${dates.length} day${dates.length === 1 ? "" : "s"} · ${openCount} time${openCount === 1 ? "" : "s"} still open`
                  : "No published times at favourite cinemas yet"}
            </em>
          </span>
          {screenings.length > 0 && <span>{open ? "Hide" : "Show"}</span>}
        </button>
      )}
      {open && screenings.length > 0 && (
        <div className="screening-picker">
          {showDateTiles && (
            <div className="showing-dates">
              {dates.map((date) => {
                const blocked = blockedDates.includes(date);
                const tile = formatDayTile(date);
                const openTimes = screenings.filter(
                  (screening) =>
                    screening.date === date && !excludedIds.includes(screening.id) && !blockedDates.includes(date),
                ).length;
                return (
                  <button
                    key={date}
                    type="button"
                    className={`showing-date${date === activeDate ? " active" : ""}${blocked || openTimes === 0 ? " blocked" : ""}`}
                    onClick={() => setSelectedDate(date)}
                  >
                    <span>{tile.weekday}</span>
                    <strong>{tile.day}</strong>
                    <em>{tile.month}</em>
                  </button>
                );
              })}
            </div>
          )}
          {showDayTimes && (
            <section className={dayBlocked ? "screening-day blocked" : "screening-day"}>
              <div className="screening-day-head">
                <strong>{formatFullDate(activeDate)}</strong>
                {pickMode ? (
                  <button type="button" className="ghost-btn" onClick={() => setSelectedDate("")}>
                    Change date
                  </button>
                ) : (
                  <button type="button" className="ghost-btn" onClick={() => onToggleDay(activeDate)}>
                    {dayBlocked ? "Can watch this day" : "Can't make this day"}
                  </button>
                )}
              </div>
              {cinemasForDay.map((cinemaSlug) => (
                <div key={cinemaSlug} className="screening-cinema">
                  <span>{(cinemaBySlug.get(cinemaSlug)?.name || cinemaSlug).replace(/^Pathé /, "")}</span>
                  <div className="time-chips">
                    {dayScreenings
                      .filter((screening) => screening.cinemaSlug === cinemaSlug)
                      .map((screening) => {
                        const skipped = !pickMode && (dayBlocked || excludedIds.includes(screening.id));
                        const chosen =
                          Boolean(selectedTicket) &&
                          selectedTicket?.cinemaSlug === screening.cinemaSlug &&
                          selectedTicket.date === screening.date &&
                          selectedTicket.start === screening.start;
                        return (
                          <button
                            key={screening.id}
                            type="button"
                            className={`time-chip${skipped ? " skipped" : ""}${chosen ? " selected" : ""}`}
                            onClick={() => {
                              if (pickMode) {
                                onPick?.(screening);
                                setOpen(false);
                                setSelectedDate("");
                                return;
                              }
                              setPending(screening);
                            }}
                          >
                            {screening.start}
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
      {pending && (
        <>
          <button className="dialog-backdrop" type="button" aria-label="Close showing question" onClick={() => setPending(null)} />
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="showing-dialog-title">
            <h2 id="showing-dialog-title">Are you going to this showing?</h2>
            <p className="dialog-movie">{movieTitle}</p>
            <p className="muted">
              {formatLongDate(pending.date)} · {pending.start} · {cinemaBySlug.get(pending.cinemaSlug)?.name || pending.cinemaSlug}
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="gold-btn"
                autoFocus
                onClick={() => {
                  onGoing(pending);
                  setPending(null);
                }}
              >
                Yes
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  onNotGoing(pending);
                  setPending(null);
                }}
              >
                No
              </button>
            </div>
            {(blockedDates.includes(pending.date) || excludedIds.includes(pending.id)) && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  onMakeAvailable(pending);
                  setPending(null);
                }}
              >
                Make available again
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function AgeRating({ rating, description }: { rating: string; description?: string }) {
  const label = ageRatingLabel(rating);
  if (!label) return null;
  return (
    <span className={`age-rating age-${label.toLowerCase()}`} title={description || rating} aria-label={`Age rating ${label}`}>
      {label}
    </span>
  );
}

function remainingShowings(item: WatchlistItem, movieScreenings: Screening[], excludedIds: string[]): Screening[] {
  return movieScreenings.filter((screening) => {
    if (excludedIds.includes(screening.id)) return false;
    if (item.blockedDates.includes(screening.date)) return false;
    if (item.wantedDates.length > 0 && !item.wantedDates.includes(screening.date)) return false;
    if (item.seeBefore && screening.date > item.seeBefore) return false;
    return true;
  });
}

function emptyWatchItem(slug: string): WatchlistItem {
  return {
    slug,
    priority: "medium",
    watched: false,
    planned: false,
    plannedTicket: null,
    ticketsBought: false,
    wantedDates: [],
    blockedDates: [],
    seeBefore: null,
    preferredCinema: null,
    willingToTravelFurther: false,
  };
}

export default function App() {
  const [section, setSection] = useState<Section>("discover");
  const [planner, setPlanner] = useState<PlannerState>(() => loadState());
  const [movies, setMovies] = useState<Movie[]>([]);
  const [cinemas, setCinemas] = useState<Cinema[]>([]);
  const [matrices, setMatrices] = useState<CinemaDayMatrix[]>([]);
  const [screenings, setScreenings] = useState<Screening[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DiscoverFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<SortKey>("screenings");
  const [selectedMovie, setSelectedMovie] = useState<string | null>(null);
  const [progress, setProgress] = useState<ShowtimeFetchProgress | null>(null);
  const [generating, setGenerating] = useState(false);
  const [replaceFor, setReplaceFor] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(toDateKey(new Date()));
  const [editWeekOnly, setEditWeekOnly] = useState(false);
  const [seenOpen, setSeenOpen] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [newlyPlannedAtHome, setNewlyPlannedAtHome] = useState<Set<string>>(new Set());
  const [watchlistLoading, setWatchlistLoading] = useState(false);

  useEffect(() => {
    saveState(planner);
  }, [planner]);

  useEffect(() => {
    if (!selectedMovie) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSelectedMovie(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedMovie]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [catalogue, cinemaList] = await Promise.all([fetchCatalogue(), fetchCinemas()]);
        if (cancelled) return;
        setMovies(catalogue);
        setCinemas(cinemaList);
        setPlanner((current) => reconcileCatalogueStatuses(current, catalogue.map((movie) => movie.slug)));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof PatheError ? err.message : "Could not load Pathé listings. Check your connection and try again.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const slugs = [...new Set([...planner.cinemas.selected, planner.cinemas.homeCinema].filter((slug): slug is string => Boolean(slug)))];
    if (!slugs.length) {
      setMatrices([]);
      return;
    }
    let cancelled = false;
    Promise.all(slugs.map((slug) => fetchCinemaMatrix(slug)))
      .then((next) => {
        if (cancelled) return;
        setMatrices(next);
        const homeSlug = planner.cinemas.homeCinema;
        const homeMatrix = homeSlug ? next.find((matrix) => matrix.cinemaSlug === homeSlug) : null;
        if (!homeMatrix) {
          setNewlyPlannedAtHome(new Set());
          return;
        }
        const reconciled = reconcileHomeCinemaMovies(planner.homeCinemaMovies, Object.keys(homeMatrix.shows));
        setNewlyPlannedAtHome(new Set(reconciled.newlyPlanned));
        setPlanner((current) => {
          if (
            reconciled.snapshot.length === current.homeCinemaMovies.length &&
            reconciled.snapshot.every((slug, index) => slug === current.homeCinemaMovies[index])
          ) {
            return current;
          }
          return { ...current, homeCinemaMovies: reconciled.snapshot };
        });
      })
      .catch(() => {
        if (!cancelled) setMatrices([]);
      });
    return () => {
      cancelled = true;
    };
  }, [planner.cinemas.selected, planner.cinemas.homeCinema]);

  const watchlistShowKey = planner.watchlist
    .filter((item) => !item.watched)
    .map((item) => item.slug)
    .sort()
    .join("|");

  useEffect(() => {
    if (section !== "watchlist" && section !== "planned") return;
    const movieSlugs = watchlistShowKey ? watchlistShowKey.split("|") : [];
    if (!movieSlugs.length || !planner.cinemas.selected.length) return;
    let cancelled = false;
    setWatchlistLoading(true);
    fetchWatchlistShowtimes({
      movieSlugs,
      cinemaSlugs: planner.cinemas.selected,
    })
      .then((result) => {
        if (!cancelled) setScreenings(result.screenings);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load Pathé showtimes for your watchlist.");
      })
      .finally(() => {
        if (!cancelled) setWatchlistLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [section, watchlistShowKey, planner.cinemas.selected]);

  const plannedItems = planner.watchlist
    .filter((item) => item.planned && !item.watched)
    .sort((a, b) => {
      const aKey = a.plannedTicket?.date && a.plannedTicket.start ? `${a.plannedTicket.date}T${a.plannedTicket.start}` : "9999";
      const bKey = b.plannedTicket?.date && b.plannedTicket.start ? `${b.plannedTicket.date}T${b.plannedTicket.start}` : "9999";
      return aKey.localeCompare(bKey);
    });

  const moviesBySlug = useMemo(() => new Map(movies.map((movie) => [movie.slug, movie])), [movies]);
  const watchBySlug = useMemo(() => new Map(planner.watchlist.map((item) => [item.slug, item])), [planner.watchlist]);
  const hiddenSlugs = useMemo(() => new Set(planner.notInterested || []), [planner.notInterested]);
  const cinemaBySlug = useMemo(() => new Map(cinemas.map((cinema) => [cinema.slug, cinema])), [cinemas]);
  const homeCinemaName = planner.cinemas.homeCinema
    ? cinemaBySlug.get(planner.cinemas.homeCinema)?.name || "your home cinema"
    : "";
  function movieHomeNotice(slug: string) {
    return homeCinemaNotice({
      movieSlug: slug,
      homeCinemaSlug: planner.cinemas.homeCinema,
      homeCinemaName,
      matrices,
      favouriteSlugs: planner.cinemas.selected,
      cinemaBySlug,
      newlyPlanned: newlyPlannedAtHome.has(slug),
    });
  }

  function screeningDays(slug: string): number {
    const selected = planner.cinemas.selected;
    if (!selected.length) {
      return moviesBySlug.get(slug)?.next24ShowtimesCount || 0;
    }
    return matrices
      .filter((matrix) => selected.includes(matrix.cinemaSlug))
      .reduce((sum, matrix) => sum + (matrix.shows[slug]?.days.length || 0), 0);
  }

  function movieScreeningsFor(slug: string): Screening[] {
    return screenings
      .filter((screening) => screening.movieSlug === slug)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes);
  }

  function isCantWatch(item: WatchlistItem): boolean {
    if (planner.cinemas.selected.length > 0 && matrices.length > 0 && screeningDays(item.slug) === 0) return true;
    const movieScreenings = movieScreeningsFor(item.slug);
    if (!movieScreenings.length) return false;
    return remainingShowings(item, movieScreenings, planner.excludedScreeningIds).length === 0;
  }

  const openWantItems = planner.watchlist.filter((item) => !item.watched && !item.planned && !isCantWatch(item));
  const cantWatchItems = planner.watchlist.filter((item) => !item.watched && !item.planned && isCantWatch(item));

  function renderWantCard(item: WatchlistItem, cantWatch: boolean) {
    const movie = moviesBySlug.get(item.slug);
    const movieScreenings = movieScreeningsFor(item.slug);
    return (
      <article key={item.slug} className={cantWatch ? "watch-card watched" : "watch-card"}>
        <img src={movie?.poster || ""} alt="" />
        <div className="watch-body">
          <div className="watch-title">
            <h2>{movie?.title || item.slug}</h2>
            {movie && <AgeRating rating={movie.rating} description={movie.ratingDescription} />}
            {movie && <span className={`badge ${kindClass(movie)}`}>{kindLabel(movie)}</span>}
            {cantWatch && <span className="badge hidden">Can't watch</span>}
          </div>
          <p className="muted">
            {movie ? `${formatRuntime(movie.runtime)} · ${screeningDays(item.slug)} screening days at favourite cinemas` : "Movie details unavailable"}
          </p>
          {cantWatch && (
            <p className="muted">
              {screeningDays(item.slug) === 0
                ? "No published times at favourite cinemas yet."
                : "No remaining showings you can make."}
            </p>
          )}
          {movieHomeNotice(item.slug) && <p className={`home-note ${movieHomeNotice(item.slug)?.kind}`}>{movieHomeNotice(item.slug)?.text}</p>}
          <WatchlistShowings
            movieTitle={movie?.title || item.slug}
            screenings={movieScreenings}
            excludedIds={planner.excludedScreeningIds}
            blockedDates={item.blockedDates}
            cinemaBySlug={cinemaBySlug}
            loading={watchlistLoading}
            onGoing={(screening) =>
              updatePlanner((current) => ({
                ...current,
                excludedScreeningIds: current.excludedScreeningIds.filter((id) => id !== screening.id),
                watchlist: current.watchlist.map((watch) =>
                  watch.slug === screening.movieSlug
                    ? {
                        ...watch,
                        planned: true,
                        watched: false,
                        ticketsBought: false,
                        blockedDates: watch.blockedDates.filter((date) => date !== screening.date),
                        plannedTicket: {
                          cinemaSlug: screening.cinemaSlug,
                          date: screening.date,
                          start: screening.start,
                        },
                      }
                    : watch,
                ),
              }))
            }
            onNotGoing={(screening) =>
              updatePlanner((current) => ({
                ...current,
                excludedScreeningIds: current.excludedScreeningIds.includes(screening.id)
                  ? current.excludedScreeningIds
                  : [...current.excludedScreeningIds, screening.id],
              }))
            }
            onMakeAvailable={(screening) =>
              updatePlanner((current) => ({
                ...current,
                excludedScreeningIds: current.excludedScreeningIds.filter((id) => id !== screening.id),
                watchlist: current.watchlist.map((watch) =>
                  watch.slug === screening.movieSlug
                    ? { ...watch, blockedDates: watch.blockedDates.filter((date) => date !== screening.date) }
                    : watch,
                ),
              }))
            }
            onToggleDay={(date) =>
              updateWatchItem(item.slug, {
                blockedDates: item.blockedDates.includes(date)
                  ? item.blockedDates.filter((blocked) => blocked !== date)
                  : [...item.blockedDates, date].sort(),
              })
            }
          />
          <details className="watch-rules">
            <summary>Planning rules</summary>
            <div className="watch-fields">
              <label>
                Priority
                <select value={item.priority} onChange={(event) => updateWatchItem(item.slug, { priority: event.target.value as Priority })}>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
              <label>
                Preferred cinema
                <select
                  value={item.preferredCinema || ""}
                  onChange={(event) => updateWatchItem(item.slug, { preferredCinema: event.target.value || null })}
                >
                  <option value="">Any favourite cinema</option>
                  {planner.cinemas.selected.map((slug) => (
                    <option key={slug} value={slug}>
                      {cinemaBySlug.get(slug)?.name || slug}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                See before
                <input
                  type="date"
                  value={item.seeBefore || ""}
                  onChange={(event) => updateWatchItem(item.slug, { seeBefore: event.target.value || null })}
                />
              </label>
            </div>
            <div className="watch-fields">
              <DateRuleEditor
                label="Only these dates"
                dates={item.wantedDates}
                onChange={(wantedDates) => updateWatchItem(item.slug, { wantedDates })}
              />
              <DateRuleEditor
                label="Can't watch on"
                dates={item.blockedDates}
                onChange={(blockedDates) => updateWatchItem(item.slug, { blockedDates })}
              />
            </div>
          </details>
          <div className="card-actions">
            <button className="ghost-btn" onClick={() => toggleSeen(item.slug)}>
              Already seen
            </button>
            <button className="ghost-btn" onClick={() => togglePlanned(item.slug)}>
              Already planned
            </button>
            <button className="ghost-btn" onClick={() => toggleNotInterested(item.slug)}>
              Not interested
            </button>
            <button className="ghost-btn" onClick={() => removeFromWatchlist(item.slug)}>
              Remove
            </button>
            <button className="ghost-btn" onClick={() => void openMovie(item.slug)}>
              Details
            </button>
          </div>
        </div>
      </article>
    );
  }

  const visibleMovies = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return movies
      .filter((movie) => {
        if (needle && !movie.title.toLowerCase().includes(needle) && !movie.genres.join(" ").toLowerCase().includes(needle)) {
          return false;
        }
        if (filter === "now" && movie.isComingSoon) return false;
        if (filter === "upcoming" && !movie.isComingSoon) return false;
        if (filter === "classic" && !movie.isClassic) return false;
        if (filter === "special" && !(movie.isSpecial && !movie.isClassic)) return false;
        const watch = watchBySlug.get(movie.slug);
        if (statusFilter === "undecided") return !watch && !hiddenSlugs.has(movie.slug);
        if (statusFilter === "seen") return Boolean(watch?.watched);
        if (statusFilter === "planned") return Boolean(watch?.planned && !watch.watched);
        if (statusFilter === "watchlist") return Boolean(watch && !watch.watched && !watch.planned);
        if (statusFilter === "hidden") return hiddenSlugs.has(movie.slug);
        if (hiddenSlugs.has(movie.slug)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === "title") return a.title.localeCompare(b.title);
        if (sort === "runtime") return (b.runtime || 0) - (a.runtime || 0);
        if (sort === "release") return (b.releaseDate || "").localeCompare(a.releaseDate || "");
        return screeningDays(b.slug) - screeningDays(a.slug) || a.title.localeCompare(b.title);
      });
  }, [movies, query, filter, statusFilter, sort, matrices, planner.cinemas.selected, watchBySlug, hiddenSlugs]);

  const statusCounts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const visible = movies.filter((movie) => {
      if (needle && !movie.title.toLowerCase().includes(needle) && !movie.genres.join(" ").toLowerCase().includes(needle)) {
        return false;
      }
      if (filter === "now") return !movie.isComingSoon;
      if (filter === "upcoming") return movie.isComingSoon;
      if (filter === "classic") return movie.isClassic;
      if (filter === "special") return movie.isSpecial && !movie.isClassic;
      return true;
    });
    return {
      all: visible.filter((movie) => !hiddenSlugs.has(movie.slug)).length,
      undecided: visible.filter((movie) => !watchBySlug.has(movie.slug) && !hiddenSlugs.has(movie.slug)).length,
      seen: visible.filter((movie) => watchBySlug.get(movie.slug)?.watched).length,
      planned: visible.filter((movie) => {
        const watch = watchBySlug.get(movie.slug);
        return Boolean(watch?.planned && !watch.watched);
      }).length,
      watchlist: visible.filter((movie) => {
        const watch = watchBySlug.get(movie.slug);
        return Boolean(watch && !watch.watched && !watch.planned);
      }).length,
      hidden: visible.filter((movie) => hiddenSlugs.has(movie.slug)).length,
    };
  }, [movies, query, filter, watchBySlug, hiddenSlugs]);

  function updatePlanner(patch: Partial<PlannerState> | ((current: PlannerState) => PlannerState)) {
    setPlanner((current) => (typeof patch === "function" ? patch(current) : { ...current, ...patch }));
  }

  function toggleWatchlist(slug: string) {
    updatePlanner((current) => {
      const existing = current.watchlist.find((item) => item.slug === slug);
      if (!existing) {
        return {
          ...current,
          watchlist: [...current.watchlist, emptyWatchItem(slug)],
          notInterested: current.notInterested.filter((item) => item !== slug),
        };
      }
      if (existing.watched || existing.planned) {
        return {
          ...current,
          watchlist: current.watchlist.map((item) => (item.slug === slug ? { ...item, watched: false, planned: false } : item)),
        };
      }
      return {
        ...current,
        watchlist: current.watchlist.filter((item) => item.slug !== slug),
      };
    });
  }

  function removeFromWatchlist(slug: string) {
    updatePlanner((current) => ({
      ...current,
      watchlist: current.watchlist.filter((item) => item.slug !== slug),
    }));
  }

  function updateWatchItem(slug: string, patch: Partial<WatchlistItem>) {
    updatePlanner((current) => ({
      ...current,
      watchlist: current.watchlist.map((item) => (item.slug === slug ? { ...item, ...patch } : item)),
    }));
  }

  function toggleNotInterested(slug: string) {
    updatePlanner((current) => {
      const hidden = current.notInterested.includes(slug);
      return {
        ...current,
        notInterested: hidden ? current.notInterested.filter((item) => item !== slug) : [...current.notInterested, slug],
        watchlist: hidden ? current.watchlist : current.watchlist.filter((item) => item.slug !== slug),
      };
    });
  }

  function toggleSeen(slug: string) {
    updatePlanner((current) => {
      const existing = current.watchlist.find((item) => item.slug === slug);
      if (!existing) {
        return {
          ...current,
          watchlist: [...current.watchlist, { ...emptyWatchItem(slug), watched: true }],
          notInterested: current.notInterested.filter((item) => item !== slug),
        };
      }
      return {
        ...current,
        watchlist: current.watchlist.map((item) =>
          item.slug === slug ? { ...item, watched: !item.watched, planned: false } : item,
        ),
        notInterested: current.notInterested.filter((item) => item !== slug),
      };
    });
  }

  function togglePlanned(slug: string) {
    updatePlanner((current) => {
      const existing = current.watchlist.find((item) => item.slug === slug);
      if (!existing) {
        return {
          ...current,
          watchlist: [...current.watchlist, { ...emptyWatchItem(slug), planned: true }],
          notInterested: current.notInterested.filter((item) => item !== slug),
        };
      }
      return {
        ...current,
        watchlist: current.watchlist.map((item) =>
          item.slug === slug
            ? {
                ...item,
                planned: !item.planned,
                watched: false,
                plannedTicket: item.planned ? null : item.plannedTicket,
                ticketsBought: item.planned ? false : item.ticketsBought,
              }
            : item,
        ),
        notInterested: current.notInterested.filter((item) => item !== slug),
      };
    });
  }

  async function openMovie(slug: string) {
    setSelectedMovie(slug);
    const current = moviesBySlug.get(slug);
    if (current?.synopsis) return;
    try {
      const enriched = await enrichMovies(movies, [slug]);
      setMovies(enriched);
    } catch {
      // Catalogue data is enough to keep browsing.
    }
  }

  async function generate() {
    const active = planner.watchlist.filter((item) => !item.watched && !item.planned);
    if (!active.length) {
      setError("Add at least one movie you still need to plan.");
      setSection("watchlist");
      return;
    }
    if (!planner.cinemas.selected.length) {
      setError("Add at least one favourite cinema in Settings.");
      setSection("availability");
      return;
    }
    setGenerating(true);
    setError(null);
    setProgress({ done: 0, total: 1, label: "Loading Pathé screening times…" });
    try {
      const result = await fetchWatchlistShowtimes({
        movieSlugs: active.map((item) => item.slug),
        cinemaSlugs: planner.cinemas.selected,
        onProgress: setProgress,
      });
      setScreenings(result.screenings);
      setMatrices((current) => {
        const byCinema = new Map(current.map((matrix) => [matrix.cinemaSlug, matrix]));
        for (const matrix of result.matrices) byCinema.set(matrix.cinemaSlug, matrix);
        return [...byCinema.values()];
      });
      const detailMovies = await enrichMovies(movies, active.map((item) => item.slug));
      setMovies(detailMovies);
      const bundle = generateSchedules({
        movies: detailMovies,
        watchlist: planner.watchlist,
        screenings: result.screenings,
        cinemas,
        cinemaPrefs: planner.cinemas,
        availability: planner.availability,
        lockedScreeningIds: planner.locked.map((item) => item.screeningId),
        excludedScreeningIds: planner.excludedScreeningIds,
      });
      if (result.missingMovies.length) {
        bundle.suggestions = bundle.suggestions.map((suggestion) => ({
          ...suggestion,
          excluded: [
            ...suggestion.excluded,
            ...result.missingMovies
              .filter((slug) => !suggestion.excluded.some((item) => item.slug === slug) && !suggestion.shows.some((show) => show.screening.movieSlug === slug))
              .map((slug) => ({
                slug,
                title: moviesBySlug.get(slug)?.title || slug,
                reason: "Pathé has not published screenings for this title at your favourite cinemas yet.",
              })),
          ],
        }));
      }
      updatePlanner({ lastSchedule: bundle });
      setSection("schedule");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate a schedule from the latest Pathé data.");
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  }

  const selected = selectedMovie ? moviesBySlug.get(selectedMovie) : null;
  const selectedWatch = selectedMovie ? watchBySlug.get(selectedMovie) : null;
  const suggestion = planner.lastSchedule?.suggestions.find((item) => item.kind === planner.lastSchedule?.selectedKind) || planner.lastSchedule?.suggestions[0];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">PATHÉ</span>
          <span className="brand-sub">Cinema Planner</span>
        </div>
        <nav className="nav">
          {SECTIONS.map((item) => (
            <button key={item.id} className={section === item.id ? "nav-btn active" : "nav-btn"} onClick={() => setSection(item.id)}>
              {item.label}
            </button>
          ))}
        </nav>
        <button className="gold-btn" onClick={() => void generate()} disabled={generating || loading}>
          {generating ? "Planning…" : "Generate schedule"}
        </button>
      </header>

      {error && (
        <div className="banner error">
          <span>{error}</span>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}
      {progress && (
        <div className="banner">
          Loading screenings {progress.done}/{progress.total}
          <div className="progress">
            <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 8}%` }} />
          </div>
        </div>
      )}

      <main className="main">
        {loading && <div className="empty">Loading Pathé movies and cinemas…</div>}
        {!loading && section === "discover" && (
          <section>
            <div className="section-head">
              <div>
                <h1>Discover</h1>
                <p>Browse Pathé’s current programme, upcoming titles, classics, and special screenings.</p>
              </div>
              <div className="toolbar">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search titles or genres" />
                <select value={filter} onChange={(event) => setFilter(event.target.value as DiscoverFilter)}>
                  <option value="all">All titles</option>
                  <option value="now">Currently playing</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="classic">Classics</option>
                  <option value="special">Specials & events</option>
                </select>
                <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
                  <option value="screenings">Most screening days</option>
                  <option value="title">Title</option>
                  <option value="release">Release date</option>
                  <option value="runtime">Runtime</option>
                </select>
              </div>
            </div>
            <div className="status-tabs" role="tablist" aria-label="Movie status">
              {(
                [
                  ["all", "All"],
                  ["undecided", "Not decided yet"],
                  ["seen", "Already seen"],
                  ["planned", "Already planned"],
                  ["watchlist", "On watchlist"],
                  ["hidden", "Not interested"],
                ] as Array<[StatusFilter, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={statusFilter === id}
                  className={statusFilter === id ? "status-tab active" : "status-tab"}
                  onClick={() => setStatusFilter(id)}
                >
                  {label}
                  <span>{statusCounts[id]}</span>
                </button>
              ))}
            </div>
            {!visibleMovies.length && <div className="empty">No movies match this search.</div>}
            {filter !== "upcoming" && visibleMovies.some((movie) => !movie.isComingSoon) && (
              <DiscoverSection
                title="Currently playing"
                movies={visibleMovies.filter((movie) => !movie.isComingSoon)}
                watchBySlug={watchBySlug}
                hiddenSlugs={hiddenSlugs}
                selectedCinemaCount={planner.cinemas.selected.length}
                screeningDays={screeningDays}
                homeNotice={movieHomeNotice}
                onOpen={openMovie}
                onToggleWatchlist={toggleWatchlist}
                onToggleSeen={toggleSeen}
                onTogglePlanned={togglePlanned}
                onToggleNotInterested={toggleNotInterested}
              />
            )}
            {filter !== "now" && visibleMovies.some((movie) => movie.isComingSoon) && (
              <DiscoverSection
                title="Upcoming"
                movies={[...visibleMovies.filter((movie) => movie.isComingSoon)].sort(byReleaseDate)}
                watchBySlug={watchBySlug}
                hiddenSlugs={hiddenSlugs}
                selectedCinemaCount={planner.cinemas.selected.length}
                screeningDays={screeningDays}
                homeNotice={movieHomeNotice}
                onOpen={openMovie}
                onToggleWatchlist={toggleWatchlist}
                onToggleSeen={toggleSeen}
                onTogglePlanned={togglePlanned}
                onToggleNotInterested={toggleNotInterested}
              />
            )}
          </section>
        )}

        {!loading && section === "watchlist" && (
          <section>
            <div className="section-head">
              <div>
                <h1>My Watchlist</h1>
                <p>Plan titles here. Movies you already have a showing for live in Planned.</p>
              </div>
            </div>
            {!openWantItems.length && !cantWatchItems.length && !planner.watchlist.some((item) => item.watched) && !(planner.notInterested || []).length && (
              <div className="empty">
                {plannedItems.length
                  ? "Nothing left to plan. Your planned movies are in Planned."
                  : "Your watchlist is empty. Add movies from Discover."}
              </div>
            )}
            {openWantItems.length > 0 && <h2 className="list-heading">Want to see</h2>}
            {watchlistLoading && <p className="muted">Loading Pathé showtimes for your watchlist…</p>}
            {openWantItems.length > 0 && <div className="watch-list">{openWantItems.map((item) => renderWantCard(item, false))}</div>}
            {cantWatchItems.length > 0 && (
              <>
                <h2 className="list-heading">Can't watch</h2>
                <p className="muted">These titles have no showings you can make at your favourite cinemas.</p>
                <div className="watch-list">{cantWatchItems.map((item) => renderWantCard(item, true))}</div>
              </>
            )}
            {planner.watchlist.some((item) => item.watched) && (
              <>
                <button
                  type="button"
                  className="section-toggle"
                  aria-expanded={seenOpen}
                  onClick={() => setSeenOpen((current) => !current)}
                >
                  <span className="chevron" aria-hidden="true">&gt;</span>
                  Already seen
                  <em>{planner.watchlist.filter((item) => item.watched).length}</em>
                </button>
                {seenOpen && (
                  <div className="watch-list">
                    {planner.watchlist.filter((item) => item.watched).map((item) => {
                      const movie = moviesBySlug.get(item.slug);
                      return (
                        <article key={item.slug} className="watch-card watched">
                          <img src={movie?.poster || ""} alt="" />
                          <div className="watch-body">
                            <div className="watch-title">
                              <h2>{movie?.title || item.slug}</h2>
                              {movie && <span className={`badge ${kindClass(movie)}`}>{kindLabel(movie)}</span>}
                              <span className="badge seen">Already seen</span>
                            </div>
                            <div className="card-actions">
                              <button className="ghost-btn" onClick={() => toggleSeen(item.slug)}>
                                Move back to watchlist
                              </button>
                              <button className="ghost-btn" onClick={() => removeFromWatchlist(item.slug)}>
                                Remove
                              </button>
                              <button className="ghost-btn" onClick={() => void openMovie(item.slug)}>
                                Details
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
            {(planner.notInterested || []).length > 0 && (
              <>
                <button
                  type="button"
                  className="section-toggle"
                  aria-expanded={hiddenOpen}
                  onClick={() => setHiddenOpen((current) => !current)}
                >
                  <span className="chevron" aria-hidden="true">&gt;</span>
                  Not interested
                  <em>{(planner.notInterested || []).length}</em>
                </button>
                {hiddenOpen && (
                  <div className="watch-list">
                    {(planner.notInterested || []).map((slug) => {
                      const movie = moviesBySlug.get(slug);
                      return (
                        <article key={slug} className="watch-card watched">
                          <img src={movie?.poster || ""} alt="" />
                          <div className="watch-body">
                            <div className="watch-title">
                              <h2>{movie?.title || slug}</h2>
                              {movie && <span className={`badge ${kindClass(movie)}`}>{kindLabel(movie)}</span>}
                              <span className="badge hidden">Not interested</span>
                            </div>
                            <div className="card-actions">
                              <button className="ghost-btn" onClick={() => toggleNotInterested(slug)}>
                                Show again
                              </button>
                              <button className="ghost-btn" onClick={() => toggleWatchlist(slug)}>
                                Add to watchlist
                              </button>
                              <button className="ghost-btn" onClick={() => void openMovie(slug)}>
                                Details
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {!loading && section === "planned" && (
          <section>
            <div className="section-head">
              <div>
                <h1>Planned movies</h1>
                <p>A clear view of the showings you already have planned.</p>
              </div>
            </div>
            {watchlistLoading && <p className="muted">Loading Pathé showtimes…</p>}
            {!plannedItems.length && <div className="empty">No planned movies yet. Pick a showing from your watchlist.</div>}
            {plannedItems.length > 0 && (
              <div className="planned-list">
                {plannedItems.map((item) => {
                  const movie = moviesBySlug.get(item.slug);
                  const ticket = item.plannedTicket;
                  const hasTicket = Boolean(ticket?.cinemaSlug && ticket.date && ticket.start);
                  return (
                    <article key={item.slug} className="watch-card planned-card">
                      <img src={movie?.poster || ""} alt="" />
                      <div className="watch-body">
                        <div className="watch-title">
                          <h2>{movie?.title || item.slug}</h2>
                          {movie && <span className={`badge ${kindClass(movie)}`}>{kindLabel(movie)}</span>}
                        </div>
                        {hasTicket && ticket ? (
                          <button
                            type="button"
                            className={`planned-showing${item.ticketsBought ? " bought" : ""}`}
                            aria-pressed={item.ticketsBought}
                            onClick={() => updateWatchItem(item.slug, { ticketsBought: !item.ticketsBought })}
                          >
                            <strong>{formatLongDate(ticket.date)}</strong>
                            <span>{ticket.start}</span>
                            <em>{(cinemaBySlug.get(ticket.cinemaSlug)?.name || ticket.cinemaSlug).replace(/^Pathé /, "")}</em>
                            <small>{item.ticketsBought ? "Tickets bought" : "Tickets not bought yet"}</small>
                          </button>
                        ) : (
                          <p className="muted">No showing chosen yet.</p>
                        )}
                        <WatchlistShowings
                          movieTitle={movie?.title || item.slug}
                          screenings={movieScreeningsFor(item.slug)}
                          excludedIds={planner.excludedScreeningIds}
                          blockedDates={item.blockedDates}
                          cinemaBySlug={cinemaBySlug}
                          loading={watchlistLoading}
                          pickMode
                          compact
                          defaultOpen={!hasTicket}
                          selectedTicket={item.plannedTicket}
                          onPick={(screening) =>
                            updateWatchItem(item.slug, {
                              plannedTicket: {
                                cinemaSlug: screening.cinemaSlug,
                                date: screening.date,
                                start: screening.start,
                              },
                              ticketsBought: false,
                            })
                          }
                          onGoing={() => undefined}
                          onNotGoing={() => undefined}
                          onMakeAvailable={() => undefined}
                          onToggleDay={() => undefined}
                        />
                        <div className="card-actions">
                          <button className="ghost-btn" onClick={() => togglePlanned(item.slug)}>
                            Move back to watchlist
                          </button>
                          <button className="ghost-btn" onClick={() => toggleSeen(item.slug)}>
                            Already seen
                          </button>
                          <button className="ghost-btn" onClick={() => removeFromWatchlist(item.slug)}>
                            Remove
                          </button>
                          <button className="ghost-btn" onClick={() => void openMovie(item.slug)}>
                            Details
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {!loading && section === "availability" && (
          <section>
            <div className="section-head">
              <div>
                <h1>My Availability</h1>
                <p>Set a weekly rhythm, then add one-off dates and blocked periods.</p>
              </div>
            </div>
            <div className="split">
              <div className="panel">
                <h2>Weekly availability</h2>
                <label className="check">
                  <input type="checkbox" checked={editWeekOnly} onChange={(event) => setEditWeekOnly(event.target.checked)} />
                  Edit week of {startOfWeekMonday(selectedDate)} only
                </label>
                {([1, 2, 3, 4, 5, 6, 0] as Weekday[]).map((day) => {
                  const weekStart = startOfWeekMonday(selectedDate);
                  const override = planner.availability.weekOverrides.find((item) => item.weekStart === weekStart);
                  const value = (editWeekOnly ? override?.days || planner.availability.weekly : planner.availability.weekly)[day];
                  const writeDay = (next: typeof value) =>
                    updatePlanner((current) => {
                      if (!editWeekOnly) {
                        return {
                          ...current,
                          availability: {
                            ...current.availability,
                            weekly: { ...current.availability.weekly, [day]: next },
                          },
                        };
                      }
                      const existing = current.availability.weekOverrides.find((item) => item.weekStart === weekStart);
                      const days = { ...(existing?.days || current.availability.weekly), [day]: next };
                      return {
                        ...current,
                        availability: {
                          ...current.availability,
                          weekOverrides: [
                            ...current.availability.weekOverrides.filter((item) => item.weekStart !== weekStart),
                            { weekStart, days },
                          ],
                        },
                      };
                    });
                  return (
                    <div key={day} className="week-row">
                      <strong>{WEEKDAY_LABELS[day]}</strong>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={value.available}
                          onChange={(event) =>
                            writeDay({ ...value, available: event.target.checked, allDay: event.target.checked ? value.allDay : false })
                          }
                        />
                        Available
                      </label>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={value.allDay}
                          disabled={!value.available}
                          onChange={(event) =>
                            writeDay({ ...value, allDay: event.target.checked })
                          }
                        />
                        All day
                      </label>
                      <input
                        type="time"
                        disabled={!value.available || value.allDay}
                        value={value.windows[0]?.start || "17:00"}
                        onChange={(event) =>
                          writeDay({ ...value, windows: [{ start: event.target.value, end: value.windows[0]?.end || "23:59" }] })
                        }
                      />
                      <input
                        type="time"
                        disabled={!value.available || value.allDay}
                        value={value.windows[0]?.end || "23:59"}
                        onChange={(event) =>
                          writeDay({ ...value, windows: [{ start: value.windows[0]?.start || "12:00", end: event.target.value }] })
                        }
                      />
                    </div>
                  );
                })}
                <div className="inline-form">
                  <button
                    className="ghost-btn"
                    onClick={() => {
                      const weekStart = startOfWeekMonday(selectedDate);
                      updatePlanner((current) => ({
                        ...current,
                        availability: {
                          ...current.availability,
                          weekOverrides: [
                            ...current.availability.weekOverrides.filter((item) => item.weekStart !== weekStart),
                            { weekStart, days: structuredClone(current.availability.weekly) },
                          ],
                        },
                      }));
                    }}
                  >
                    Copy weekly hours onto week of {startOfWeekMonday(selectedDate)}
                  </button>
                </div>
              </div>

              <div className="panel">
                <h2>Calendar exceptions</h2>
                <div className="month-nav">
                  <button className="ghost-btn" onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))}>
                    Previous
                  </button>
                  <strong>
                    {calendarMonth.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
                  </strong>
                  <button className="ghost-btn" onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))}>
                    Next
                  </button>
                </div>
                <div className="calendar">
                  {Array.from({ length: new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate() }, (_, index) => {
                    const date = toDateKey(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index + 1));
                    const exception = planner.availability.exceptions.find((item) => item.date === date);
                    return (
                      <button
                        key={date}
                        className={`day ${selectedDate === date ? "selected" : ""} ${exception?.kind || ""}`}
                        onClick={() => setSelectedDate(date)}
                      >
                        {index + 1}
                      </button>
                    );
                  })}
                </div>
                <DateEditor
                  date={selectedDate}
                  exception={planner.availability.exceptions.find((item) => item.date === selectedDate)}
                  onSave={(exception) =>
                    updatePlanner((current) => ({
                      ...current,
                      availability: {
                        ...current.availability,
                        exceptions: [...current.availability.exceptions.filter((item) => item.date !== selectedDate), exception],
                      },
                    }))
                  }
                  onClear={() =>
                    updatePlanner((current) => ({
                      ...current,
                      availability: {
                        ...current.availability,
                        exceptions: current.availability.exceptions.filter((item) => item.date !== selectedDate),
                      },
                    }))
                  }
                />
              </div>
            </div>
          </section>
        )}

        {!loading && section === "settings" && (
          <section>
            <div className="section-head">
              <div>
                <h1>Settings</h1>
                <p>Choose the Pathé cinemas this planner should use.</p>
              </div>
            </div>
            <div className="panel">
              <h2>Favourite cinemas</h2>
              <p className="muted">Schedules only use these cinemas. Rank matters: earlier favourites win when two screenings are otherwise similar.</p>
              <label>
                Home cinema
                <select
                  value={planner.cinemas.homeCinema || ""}
                  onChange={(event) =>
                    updatePlanner((current) => ({
                      ...current,
                      homeCinemaMovies: [],
                      cinemas: { ...current.cinemas, homeCinema: event.target.value || null },
                    }))
                  }
                >
                  <option value="">None</option>
                  {cinemas.map((cinema) => (
                    <option key={cinema.slug} value={cinema.slug}>
                      {cinema.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">If a title is only playing at a farther favourite, the planner flags it when Pathé lists it at your home cinema.</p>
              <div className="cinema-grid">
                {cinemas.map((cinema) => {
                  const rank = planner.cinemas.selected.indexOf(cinema.slug);
                  return (
                    <button
                      key={cinema.slug}
                      className={rank >= 0 ? "cinema-chip selected" : "cinema-chip"}
                      onClick={() =>
                        updatePlanner((current) => {
                          const selectedCinemas = current.cinemas.selected.includes(cinema.slug)
                            ? current.cinemas.selected.filter((slug) => slug !== cinema.slug)
                            : [...current.cinemas.selected, cinema.slug];
                          return { ...current, cinemas: { ...current.cinemas, selected: selectedCinemas } };
                        })
                      }
                    >
                      <strong>{cinema.name}</strong>
                      <span>{cinema.city}</span>
                      {rank >= 0 && <em>#{rank + 1}</em>}
                    </button>
                  );
                })}
              </div>
              {planner.cinemas.selected.length > 1 && (
                <div className="rank-list">
                  {planner.cinemas.selected.map((slug, index) => (
                    <div key={slug} className="rank-row">
                      <span>
                        {index + 1}. {cinemaBySlug.get(slug)?.name || slug}
                      </span>
                      <button
                        className="ghost-btn"
                        disabled={index === 0}
                        onClick={() =>
                          updatePlanner((current) => {
                            const next = [...current.cinemas.selected];
                            [next[index - 1], next[index]] = [next[index], next[index - 1]];
                            return { ...current, cinemas: { ...current.cinemas, selected: next } };
                          })
                        }
                      >
                        Up
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {!loading && section === "schedule" && (
          <section>
            <div className="section-head">
              <div>
                <h1>My Schedule</h1>
                <p>Compare suggested combinations, lock screenings, and open Pathé to buy tickets yourself.</p>
              </div>
              <button className="gold-btn" onClick={() => void generate()} disabled={generating}>
                Recalculate
              </button>
            </div>
            {!planner.lastSchedule && <div className="empty">Generate a schedule after choosing movies, availability, and cinemas.</div>}
            {planner.lastSchedule && (
              <>
                <div className="suggestion-tabs">
                  {planner.lastSchedule.suggestions.map((item) => (
                    <button
                      key={item.kind}
                      className={planner.lastSchedule?.selectedKind === item.kind ? "suggestion-tab active" : "suggestion-tab"}
                      onClick={() =>
                        updatePlanner((current) => ({
                          ...current,
                          lastSchedule: current.lastSchedule ? { ...current.lastSchedule, selectedKind: item.kind } : current.lastSchedule,
                        }))
                      }
                    >
                      <strong>{item.title}</strong>
                      <span>
                        {item.movieCount} movies · {item.cinemaHops} cinema changes
                      </span>
                    </button>
                  ))}
                </div>
                {suggestion && (
                  <>
                    <p className="explanation">{suggestion.explanation}</p>
                    <div className="timeline">
                      {suggestion.shows.map((show) => {
                        const movie = moviesBySlug.get(show.screening.movieSlug);
                        return (
                        <article key={show.screening.id} className="show-card">
                          <img src={movie?.poster || ""} alt="" />
                          <div className="show-body">
                          <div>
                            <p className="muted">
                              {formatLongDate(show.screening.date)} · {show.screening.start}–{show.screening.end}
                            </p>
                            <h2>{show.movieTitle}</h2>
                            <p>
                              {show.cinemaName}
                              {show.screening.auditorium ? ` · Hall ${show.screening.auditorium}` : ""}
                              {versionLabel(show.screening.version) ? ` · ${versionLabel(show.screening.version)}` : ""}
                            </p>
                            <p className="muted">
                              {formatTags(show.screening.tags).join(" · ")}
                              {show.travelFromPrevious ? ` · ${show.travelFromPrevious} min transfer` : ""}
                              {show.locked ? " · Locked" : ""}
                            </p>
                          </div>
                          <div className="card-actions">
                            <a className="gold-btn" href={show.screening.bookingUrl} target="_blank" rel="noreferrer">
                              Book on Pathé
                            </a>
                            <button
                              className="ghost-btn"
                              onClick={() =>
                                updatePlanner((current) => {
                                  const locked = current.locked.some((item) => item.screeningId === show.screening.id)
                                    ? current.locked.filter((item) => item.screeningId !== show.screening.id)
                                    : [...current.locked, { screeningId: show.screening.id, movieSlug: show.screening.movieSlug }];
                                  return { ...current, locked };
                                })
                              }
                            >
                              {planner.locked.some((item) => item.screeningId === show.screening.id) ? "Unlock" : "Lock"}
                            </button>
                            <button className="ghost-btn" onClick={() => setReplaceFor(show.screening.id)}>
                              Replace
                            </button>
                            <button
                              className="ghost-btn"
                              onClick={() =>
                                updatePlanner((current) => ({
                                  ...current,
                                  excludedScreeningIds: [...new Set([...current.excludedScreeningIds, show.screening.id])],
                                }))
                              }
                            >
                              Exclude
                            </button>
                          </div>
                          {replaceFor === show.screening.id && (
                            <div className="replace-list">
                              {screenings
                                .filter((item) => item.movieSlug === show.screening.movieSlug && item.id !== show.screening.id)
                                .slice(0, 12)
                                .map((item) => (
                                  <button
                                    key={item.id}
                                    className="ghost-btn"
                                    onClick={() => {
                                      if (!planner.lastSchedule) return;
                                      updatePlanner({
                                        lastSchedule: replaceScreening(
                                          planner.lastSchedule,
                                          suggestion.kind,
                                          show.screening.id,
                                          item,
                                          movies,
                                          cinemas,
                                        ),
                                      });
                                      setReplaceFor(null);
                                    }}
                                  >
                                    {formatLongDate(item.date)} {item.start} · {cinemaBySlug.get(item.cinemaSlug)?.name}
                                  </button>
                                ))}
                              {!screenings.length && <p className="muted">Recalculate first to load alternative Pathé showtimes.</p>}
                            </div>
                          )}
                          </div>
                        </article>
                        );
                      })}
                    </div>
                    {!!suggestion.excluded.length && (
                      <div className="panel">
                        <h2>Not scheduled</h2>
                        {suggestion.excluded.map((item) => (
                          <p key={item.slug}>
                            <strong>{item.title}.</strong> {item.reason}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {selected && (
        <>
          <button className="drawer-backdrop" aria-label="Close movie details" onClick={() => setSelectedMovie(null)} />
          <aside className="drawer">
            <button className="ghost-btn close" onClick={() => setSelectedMovie(null)}>
              Close
            </button>
            {selected.backdrop && <div className="drawer-hero" style={{ backgroundImage: `url(${selected.backdrop})` }} />}
            <div className="drawer-body">
              <span className={`badge ${kindClass(selected)}`}>{kindLabel(selected)}</span>
              {selectedWatch?.watched && <span className="badge seen">Already seen</span>}
              {selectedWatch?.planned && !selectedWatch.watched && <span className="badge planned">Already planned</span>}
              {hiddenSlugs.has(selected.slug) && <span className="badge hidden">Not interested</span>}
              <h1>{selected.title}</h1>
              <p className="muted rating-line">
                <AgeRating rating={selected.rating} description={selected.ratingDescription} />
                {[selected.year, formatRuntime(selected.runtime), selected.genres.join(" / ")].filter(Boolean).join(" · ")}
              </p>
              <p>{selected.synopsis || "No synopsis is available from Pathé for this title yet."}</p>
              {selected.directors && <p className="muted">Directed by {selected.directors}</p>}
              <div className="card-actions">
                <button className="gold-btn" onClick={() => toggleWatchlist(selected.slug)}>
                  {selectedWatch && !selectedWatch.watched && !selectedWatch.planned ? "Remove from watchlist" : "Add to watchlist"}
                </button>
                <button className={selectedWatch?.watched ? "ghost-btn active" : "ghost-btn"} onClick={() => toggleSeen(selected.slug)}>
                  {selectedWatch?.watched ? "Mark as not seen" : "Already seen"}
                </button>
                <button className={selectedWatch?.planned ? "ghost-btn active" : "ghost-btn"} onClick={() => togglePlanned(selected.slug)}>
                  {selectedWatch?.planned ? "Mark as not planned" : "Already planned"}
                </button>
                <button className={hiddenSlugs.has(selected.slug) ? "ghost-btn active" : "ghost-btn"} onClick={() => toggleNotInterested(selected.slug)}>
                  {hiddenSlugs.has(selected.slug) ? "Show again" : "Not interested"}
                </button>
                <a className="ghost-btn" href={selected.pageUrl} target="_blank" rel="noreferrer">
                  Open Pathé page
                </a>
              </div>
              {selectedWatch && !selectedWatch.watched && !selectedWatch.planned && <p className="muted">Priority: {priorityLabel(selectedWatch.priority)}</p>}
              {movieHomeNotice(selected.slug) && <p className={`home-note ${movieHomeNotice(selected.slug)?.kind}`}>{movieHomeNotice(selected.slug)?.text}</p>}
            </div>
          </aside>
        </>
      )}

      <nav className="mobile-nav">
        {SECTIONS.map((item) => (
          <button key={item.id} className={section === item.id ? "active" : ""} onClick={() => setSection(item.id)}>
            {item.label.replace("My ", "")}
          </button>
        ))}
      </nav>
      <footer className="footer">Unofficial planner using Pathé Netherlands public listings. Tickets are purchased on Pathé, not in this app.</footer>
    </div>
  );
}

function DiscoverSection({
  title,
  movies,
  watchBySlug,
  hiddenSlugs,
  selectedCinemaCount,
  screeningDays,
  homeNotice,
  onOpen,
  onToggleWatchlist,
  onToggleSeen,
  onTogglePlanned,
  onToggleNotInterested,
}: {
  title: string;
  movies: Movie[];
  watchBySlug: Map<string, WatchlistItem>;
  hiddenSlugs: Set<string>;
  selectedCinemaCount: number;
  screeningDays: (slug: string) => number;
  homeNotice: (slug: string) => { kind: "coming" | "waiting"; text: string } | null;
  onOpen: (slug: string) => Promise<void>;
  onToggleWatchlist: (slug: string) => void;
  onToggleSeen: (slug: string) => void;
  onTogglePlanned: (slug: string) => void;
  onToggleNotInterested: (slug: string) => void;
}) {
  return (
    <section className="discover-section">
      <h2>{title}</h2>
      <div className="poster-grid">
        {movies.map((movie) => {
          const watch = watchBySlug.get(movie.slug);
          const hidden = hiddenSlugs.has(movie.slug);
          return (
            <article key={movie.slug} className={`poster-card ${watch?.watched || watch?.planned || hidden ? "watched" : ""}`}>
              <button className="poster-hit" onClick={() => void onOpen(movie.slug)}>
                {movie.poster ? <img src={movie.poster} alt="" /> : <div className="poster-fallback">{movie.title}</div>}
                <span className={`badge ${kindClass(movie)}`}>{kindLabel(movie)}</span>
                <AgeRating rating={movie.rating} description={movie.ratingDescription} />
                {watch?.watched && <span className="badge seen">Already seen</span>}
                {watch?.planned && !watch.watched && <span className="badge planned">Already planned</span>}
                {hidden && <span className="badge hidden">Not interested</span>}
              </button>
              <div className="poster-meta">
                <h2>{movie.title}</h2>
                <p>{[movie.year, formatRuntime(movie.runtime), movie.genres[0]].filter(Boolean).join(" · ")}</p>
                <p className="muted">
                  {selectedCinemaCount
                    ? `${screeningDays(movie.slug)} screening days at favourite cinemas`
                    : `${movie.next24ShowtimesCount} screenings in the next 24h`}
                </p>
                {movie.isComingSoon && movie.releaseDate && <p className="muted">Release {movie.releaseDate}</p>}
                {homeNotice(movie.slug) && <p className={`home-note ${homeNotice(movie.slug)?.kind}`}>{homeNotice(movie.slug)?.text}</p>}
                <div className="card-actions">
                  <button
                    className={watch && !watch.watched && !watch.planned ? "ghost-btn active" : "ghost-btn"}
                    onClick={() => onToggleWatchlist(movie.slug)}
                  >
                    {watch && !watch.watched && !watch.planned ? "On watchlist" : "Add to watchlist"}
                  </button>
                  <button className={watch?.watched ? "ghost-btn active" : "ghost-btn"} onClick={() => onToggleSeen(movie.slug)}>
                    {watch?.watched ? "Seen" : "Already seen"}
                  </button>
                  <button className={watch?.planned ? "ghost-btn active" : "ghost-btn"} onClick={() => onTogglePlanned(movie.slug)}>
                    {watch?.planned ? "Planned" : "Already planned"}
                  </button>
                  <button className={hidden ? "ghost-btn active" : "ghost-btn"} onClick={() => onToggleNotInterested(movie.slug)}>
                    {hidden ? "Undo hide" : "Not interested"}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function DateEditor({
  date,
  exception,
  onSave,
  onClear,
}: {
  date: string;
  exception?: DateException;
  onSave: (exception: DateException) => void;
  onClear: () => void;
}) {
  const [kind, setKind] = useState<DateException["kind"]>(exception?.kind || "available");
  const [allDay, setAllDay] = useState(exception?.allDay ?? true);
  const [window, setWindow] = useState<TimeWindow>(exception?.windows[0] || { start: "18:00", end: "23:00" });

  useEffect(() => {
    setKind(exception?.kind || "available");
    setAllDay(exception?.allDay ?? true);
    setWindow(exception?.windows[0] || { start: "18:00", end: "23:00" });
  }, [date, exception]);

  return (
    <div className="date-editor">
      <h3>{formatLongDate(date)}</h3>
      <div className="watch-controls">
        <label>
          Type
          <select value={kind} onChange={(event) => setKind(event.target.value as DateException["kind"])}>
            <option value="available">Available</option>
            <option value="blocked">Blocked</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} />
          All day
        </label>
        <input type="time" disabled={allDay} value={window.start} onChange={(event) => setWindow({ ...window, start: event.target.value })} />
        <input type="time" disabled={allDay} value={window.end} onChange={(event) => setWindow({ ...window, end: event.target.value })} />
      </div>
      <div className="card-actions">
        <button className="gold-btn" onClick={() => onSave({ date, kind, allDay, windows: allDay ? [] : [window] })}>
          Save date
        </button>
        <button className="ghost-btn" onClick={onClear}>
          Clear exception
        </button>
      </div>
    </div>
  );
}
