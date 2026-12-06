"use strict";
// Pure helpers for GET /api/ha/library and /api/ha/library/:id: a read-only view of the movie and
// series library for a home dashboard (posters, titles, descriptions). No server state, so they
// can be tested with node.
//
// The endpoints are OFF unless config.ha_library_key is set to a long random string (same rules as
// ha_stats_key), so nothing changes on installs that don't configure it (Windows included).
// Only whitelisted fields leave the server: never file paths, file sizes, user data or history.

const TMDB_IMG = /^https:\/\/image\.tmdb\.org\/t\/p\/[\w/.-]+$/;
const tmdbOnly = u => (typeof u === "string" && TMDB_IMG.test(u) ? u : null);
const str = (v, max) => (typeof v === "string" && v ? v.slice(0, max) : null);
const num = v => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);

function genresOf(g) {
  const list = Array.isArray(g) ? g : typeof g === "string" ? g.split(",") : [];
  return list.map(x => String(x).trim()).filter(Boolean).slice(0, 4).map(x => x.slice(0, 40));
}

// One grid card.
function libraryListItem(item) {
  return {
    id: item._id,
    type: item.type === "tvshow" ? "tvshow" : "movie",
    title: str(item.title, 200) || "Okänd",
    year: num(item.year),
    rating: num(item.rating),
    genres: genresOf(item.genres),
    poster: tmdbOnly(item.poster_url),
    added_at: str(item.added_at, 40)
  };
}

// config.libraries -> the movie/series libraries a dashboard may show as tabs (id, name, type only;
// never paths). IPTV, music and other kinds are left out.
function libraryInfo(libs) {
  return (Array.isArray(libs) ? libs : [])
    .filter(l => l && typeof l.id === "string" && /^[A-Za-z0-9-]{1,80}$/.test(l.id) && (l.type === "movies" || l.type === "tvshows"))
    .map(l => ({ id: l.id, name: str(l.name, 80) || "Bibliotek", type: l.type === "tvshows" ? "tvshow" : "movie" }));
}

// Query string -> safe options. type: movie|tvshow (default movie); sort: recent|title|rating;
// q: free text (max 80 chars, matched case-insensitively as plain text); limit 1..100; offset >= 0.
function libraryQuery(q) {
  q = q || {};
  const type = q.type === "tvshow" ? "tvshow" : "movie";
  const sort = ["recent", "title", "rating"].includes(q.sort) ? q.sort : "recent";
  const text = typeof q.q === "string" ? q.q.trim().slice(0, 80).toLowerCase() : "";
  const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 60));
  const offset = Math.min(100000, Math.max(0, parseInt(q.offset, 10) || 0));
  const library = typeof q.library === "string" && /^[A-Za-z0-9-]{1,80}$/.test(q.library) ? q.library : null;
  return { type, sort, text, limit, offset, library };
}

// items: media records of one type. Returns { items, total, offset, limit }.
function buildLibraryList(items, opts) {
  let list = (items || []).filter(i => i && i._id && i.type === opts.type && (!opts.library || i.library_id === opts.library));
  if (opts.text) list = list.filter(i => String(i.title || "").toLowerCase().includes(opts.text));
  const byTitle = (a, b) => String(a.title || "").localeCompare(String(b.title || ""), "sv");
  if (opts.sort === "title") list.sort(byTitle);
  else if (opts.sort === "rating") list.sort((a, b) => (num(b.rating) || 0) - (num(a.rating) || 0) || byTitle(a, b));
  else list.sort((a, b) => String(b.added_at || "").localeCompare(String(a.added_at || "")) || byTitle(a, b));
  return {
    items: list.slice(opts.offset, opts.offset + opts.limit).map(libraryListItem),
    total: list.length, offset: opts.offset, limit: opts.limit
  };
}

// The detail page. episodes: the series' episode records (only counted, never listed with paths).
function libraryDetail(item, episodes) {
  const base = libraryListItem(item);
  const out = {
    ...base,
    overview: str(item.overview, 1500),
    backdrop: tmdbOnly(item.backdrop_url),
    collection: str(item.collection_name, 120)
  };
  if (base.type === "tvshow") {
    const eps = (episodes || []).filter(e => e && e.type === "episode");
    const seasons = new Set(eps.map(e => Number(e.season)).filter(Number.isFinite));
    out.seasons = seasons.size;
    out.episodes = eps.length;
    out.status = str(item.status, 40);
  }
  return out;
}

module.exports = { libraryInfo, libraryListItem, libraryQuery, buildLibraryList, libraryDetail };
