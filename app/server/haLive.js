"use strict";
// Pure helpers for GET /api/ha/live: a read-only list of the live-TV channels for a home dashboard
// (id, name, logo, group, and what is on now/next from the EPG). No server state, so they can be
// tested with node.
//
// The endpoint is OFF unless config.ha_library_key is set (same key and same local-only rule as
// /api/ha/library), so nothing changes on installs that don't configure it (Windows included).
// Optional config.ha_live_user (a username) makes the list follow that user's chosen TV groups, like
// the web does; without it nothing is hidden. Only whitelisted fields leave the server. NEVER the
// stream address (`url`), the playlist address or anything with the provider's login: the channel `url` field is not read at all here, and a
// logo address is only passed on when it is a plain http(s) address without a login, query string
// or fragment (provider logins usually travel in those).

const { filterVisibleGroups } = require("./iptvOrder");

const str = (v, max) => (typeof v === "string" && v ? v.slice(0, max) : null);
const num = v => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);

// A logo address is data from the provider's list, so it is checked: http/https only, no
// user:password@, no ?query or #fragment, a sensible length. Anything else becomes null.
function safeLogo(u) {
  if (typeof u !== "string" || u.length > 300) return null;
  let p;
  try { p = new URL(u); } catch { return null; }
  if (p.protocol !== "https:" && p.protocol !== "http:") return null;
  if (p.username || p.password || p.search || p.hash) return null;
  return p.href;
}

// Query string -> safe options. group: exact group name (max 120 chars); q: free text matched
// case-insensitively against the name (max 80 chars); limit 1..200 (default 100); offset >= 0.
function liveQuery(q) {
  q = q || {};
  const group = typeof q.group === "string" && q.group.trim() ? q.group.trim().slice(0, 120) : null;
  const text = typeof q.q === "string" ? q.q.trim().slice(0, 80).toLowerCase() : "";
  const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 100));
  const offset = Math.min(100000, Math.max(0, parseInt(q.offset, 10) || 0));
  return { group, text, limit, offset };
}

// The group a live channel belongs to, the same key the web client uses (/api/iptv/groups): the
// detected country when there is one, otherwise the provider's group-title.
const groupKey = c => (c.country ? c.country : c.group);

// Applies the web's group view to live channels that are already sorted in the provider's order
// and have no dividers. Groups are counted per groupKey and sorted A-Z like /api/iptv/groups.
// user (optional): the account whose "TV-länder och språk" choice (iptv_group_filter /
// iptv_visible_groups) should apply; channels in hidden groups are dropped, so they are gone from
// the list, the counts and the search alike. Without a user nothing is hidden. The user record is
// only read for that choice and is never part of the result.
// Returns { channels, groups: [{ name, count }] }.
function groupedLive(channels, user) {
  const live = (channels || []).filter(c => c && c._id && (c.type || "live") === "live");
  const counts = new Map();
  for (const c of live) { const k = groupKey(c); counts.set(k, (counts.get(k) || 0) + 1); }
  const all = [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const groups = user ? filterVisibleGroups(all, user) : all;
  const visible = new Set(groups.map(g => g.name));
  return { channels: live.filter(c => visible.has(groupKey(c))), groups };
}

// channels: the live channels from groupedLive (hidden groups already gone).
// Returns { page, total } where page is the slice to show (still full records; use liveChannel).
function pickLivePage(channels, opts) {
  let list = (channels || []).filter(c => c && c._id && (c.type || "live") === "live");
  if (opts.group) list = list.filter(c => groupKey(c) === opts.group);
  if (opts.text) list = list.filter(c => String(c.name || "").toLowerCase().includes(opts.text));
  return { page: list.slice(opts.offset, opts.offset + opts.limit), total: list.length };
}

// What is on now and next for one channel, from that channel's programmes (matched on tvg_id by
// the caller). Now = started and not over (a missing stop counts as still running); next = the
// earliest one that starts later. Returns { now, next } with null where unknown.
function nowNext(programmes, nowMs) {
  let now = null, next = null;
  for (const p of programmes || []) {
    const start = num(p && p.start), stop = num(p && p.stop);
    if (start === null) continue;
    const item = { title: str(p.title, 200) || "", start, stop };
    if (start <= nowMs && (stop === null || stop > nowMs)) { if (!now || start > now.start) now = item; }
    else if (start > nowMs) { if (!next || start < next.start) next = item; }
  }
  return { now, next };
}

// One channel as the dashboard sees it. epg: the { now, next } from nowNext, or null.
function liveChannel(c, epg) {
  return {
    id: c._id,
    name: str(c.name, 120) || "Okänd kanal",
    logo: safeLogo(c.logo),
    group: str(groupKey(c), 120) || "Övrigt",
    now: epg && epg.now ? { title: epg.now.title, start: epg.now.start, stop: epg.now.stop } : null,
    next: epg && epg.next ? { title: epg.next.title, start: epg.next.start } : null
  };
}

module.exports = { safeLogo, liveQuery, groupKey, groupedLive, pickLivePage, nowNext, liveChannel };
