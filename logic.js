(function (root) {
  "use strict";

  var L = {};
  var TZ = "America/New_York";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  L.DEFAULTS = {
    tab: "all", type: "both", min: 3000, max: 5500, areas: [],
    walk: 0, avail: "any", found: "any", status: "any", fav: "any", sort: "newest"
  };

  var PRICE_STEPS = [];
  for (var p = 3000; p <= 5500; p += 250) PRICE_STEPS.push(p);

  function copy(s) {
    var o = {};
    for (var k in s) o[k] = s[k];
    for (var d in L.DEFAULTS) if (o[d] === undefined) o[d] = L.DEFAULTS[d];
    o.areas = (o.areas || []).slice();
    return o;
  }

  function has(list, v) { return list.indexOf(v) >= 0; }

  L.normalize = function (rec, source, order) {
    var isUnit = source === "building";
    return {
      source: source,
      beds: rec.beds,
      rent: rec.rent == null ? null : rec.rent,
      area: rec.area || "Unknown",
      walk: rec.walk_min == null ? null : rec.walk_min,
      availNow: isUnit ? (rec.available_now == null ? null : rec.available_now) : null,
      availDate: rec.available || null,
      foundAt: rec.found_at || "",
      order: order || 0,
      rec: rec
    };
  };

  // Listing sites: the name shown on cards and the only host their links may point to.
  var SOURCES = {
    streeteasy: { name: "StreetEasy", host: "streeteasy.com" },
    corcoran: { name: "Corcoran", host: "www.corcoran.com" },
    nestseekers: { name: "Nest Seekers", host: "www.nestseekers.com" },
    craigslist: { name: "Craigslist", host: "www.craigslist.org" },
    heller: { name: "Heller", host: "hellerorg.com" },
    email: { name: "By email", host: null }
  };
  L.sourceInfo = function (source) {
    var s = Object.prototype.hasOwnProperty.call(SOURCES, source) ? SOURCES[source] : null;
    return s ? { name: s.name, host: s.host } : null;
  };

  // Hand-added listings (statuses.manual): listing fields only, skipped when the feed already has them.
  var MANUAL_KEYS = ["source", "path", "url", "address", "area", "rent", "beds", "baths", "sqft", "available",
    "walk_min", "photo", "rent_note", "unknowns", "first_seen", "found_at", "listed", "no_fee"];
  L.manualRecords = function (statuses, existing) {
    var rows = statuses && Array.isArray(statuses.manual) ? statuses.manual : [];
    var seen = {};
    (existing || []).forEach(function (r) { if (r && r.path) seen[r.path] = true; });
    var out = [];
    rows.forEach(function (m) {
      if (!m || typeof m !== "object") return;
      var info = L.sourceInfo(m.source);
      if (!info || typeof m.path !== "string" || !m.path || seen[m.path]) return;
      if (typeof m.address !== "string" || !m.address) return;
      if (typeof m.rent !== "number" || typeof m.beds !== "number") return;
      var r = { manual: true };
      MANUAL_KEYS.forEach(function (k) { if (m[k] !== undefined) r[k] = m[k]; });
      if (!info.host) delete r.url;
      seen[m.path] = true;
      out.push(r);
    });
    return out;
  };

  L.availability = function (item, today) {
    if (item.availNow === true) return "now";
    if (item.availDate) return item.availDate <= today ? "now" : item.availDate;
    return null;
  };

  var nyFmt = null;
  L.foundDay = function (item) {
    var rec = item.rec || {};
    if (rec.found_at) {
      var d = new Date(rec.found_at);
      if (!isNaN(d.getTime())) {
        if (!nyFmt) nyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
        return nyFmt.format(d);
      }
    }
    return rec.first_seen || "";
  };

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function lastDayOfMonth(ym) {
    var y = parseInt(ym.slice(0, 4), 10), m = parseInt(ym.slice(5, 7), 10);
    return ym + "-" + pad(new Date(Date.UTC(y, m, 0)).getUTCDate());
  }

  function minusDays(day, n) {
    var d = new Date(day + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - n);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }

  function range(state) {
    return state.min <= state.max ? [state.min, state.max] : [state.max, state.min];
  }

  L.matches = function (item, state, today) {
    // The "streeteasy" tab id stays for old #streeteasy links; it now holds every listing site.
    if (state.tab === "streeteasy" && item.source === "building") return false;
    if (state.tab === "buildings" && item.source !== "building") return false;
    if (state.type === "studio" && item.beds !== 0) return false;
    if (state.type === "1br" && item.beds !== 1) return false;
    var r = range(state);
    if (r[0] !== L.DEFAULTS.min || r[1] !== L.DEFAULTS.max) {
      if (item.rent == null || item.rent < r[0] || item.rent > r[1]) return false;
    }
    if (state.areas.length && !has(state.areas, item.area)) return false;
    if (state.walk) {
      if (item.walk == null || item.walk > state.walk) return false;
    }
    if (state.avail !== "any") {
      var a = L.availability(item, today);
      if (a == null) return false;
      if (state.avail === "now") {
        if (a !== "now") return false;
      } else if (a !== "now" && a > lastDayOfMonth(state.avail)) {
        return false;
      }
    }
    if (state.found !== "any") {
      var f = L.foundDay(item);
      if (!f) return false;
      if (state.found === "today" && f !== today) return false;
      if (state.found === "3d" && f < minusDays(today, 2)) return false;
    }
    if (state.status && state.status !== "any" && L.stateOf(item) !== state.status) return false;
    if (state.fav === "yes" && !item.fav) return false;
    return true;
  };

  // ---- Unit status (statuses.json) ----

  L.STATES = ["contacted", "tour_requested", "tour_booked", "visited", "applied", "dropped"];
  L.STATUS_LABELS = {
    contacted: "Contacted", tour_requested: "Tour requested", tour_booked: "Tour booked",
    visited: "Visited", applied: "Applied", dropped: "Dropped"
  };

  var ORDINALS = {
    first: "1", second: "2", third: "3", fourth: "4", fifth: "5", sixth: "6",
    seventh: "7", eighth: "8", ninth: "9", tenth: "10", eleventh: "11", twelfth: "12"
  };
  var STREET_WORDS = {
    west: "w", east: "e", north: "n", south: "s",
    street: "st", avenue: "ave", av: "ave"
  };

  // "110 Ninth Avenue #3Z" and "110 9th Ave" -> "110 9 ave".
  L.streetKey = function (address) {
    var s = String(address || "").toLowerCase().split("#")[0].split(",")[0].replace(/\./g, " ");
    return s.split(/\s+/).filter(function (t) { return t; }).map(function (t) {
      if (ORDINALS[t]) return ORDINALS[t];
      if (STREET_WORDS[t]) return STREET_WORDS[t];
      var m = /^(\d+)(st|nd|rd|th)$/.exec(t);
      return m ? m[1] : t;
    }).join(" ");
  };

  // "N07J" -> "n7j", "225-1R" -> "2251r".
  L.unitKey = function (s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(^|[^0-9])0+(?=[0-9])/g, "$1");
  };

  L.buildingId = function (rec) {
    var m = /^\/building\/([^\/?#]+)/.exec(String((rec && rec.path) || ""));
    return m ? m[1] : null;
  };

  L.listingUnit = function (rec) {
    if (rec && rec.unit != null && String(rec.unit) !== "") return L.unitKey(rec.unit);
    var addr = String((rec && rec.address) || ""), i = addr.indexOf("#");
    if (i >= 0) return L.unitKey(addr.slice(i + 1).split(/\s/)[0]);
    var parts = String((rec && rec.path) || "").split("/").filter(function (p) { return p; });
    if (parts.length === 3 && parts[0] === "building") return L.unitKey(parts[2]);
    return "";
  };

  function rawUnit(rec) {
    if (rec.unit != null) return String(rec.unit);
    var addr = String(rec.address || ""), i = addr.indexOf("#");
    if (i >= 0) return addr.slice(i + 1).split(/\s/)[0];
    var parts = String(rec.path || "").split("/").filter(function (p) { return p; });
    return parts.length === 3 && parts[0] === "building" ? parts[2] : "";
  }

  // A rough floor from the unit number: "10D" -> 10, "461" -> 4, "1920" -> 19, "5/C" -> 5.
  // Null when the unit gives no clear floor: "PH", "N07J", "9", "2251R".
  L.floorOf = function (rec) {
    if (!rec) return null;
    if (typeof rec.floor === "number" && rec.floor > 0 && rec.floor % 1 === 0) return rec.floor;
    var m = /^(\d+)([-\/]?[A-Z]+(?:-[A-Z]+)?)?$/.exec(rawUnit(rec).trim().toUpperCase());
    if (!m) return null;
    var d = m[1], n = null;
    if (d.length <= 2) n = m[2] ? Number(d) : null;
    else if (d.length === 3) n = Number(d[0]);
    else if (d.length === 4 && !m[2]) n = Number(d.slice(0, 2));
    return n ? n : null;
  };

  L.floorLabel = function (rec) {
    var n = L.floorOf(rec);
    if (n == null) return null;
    var t = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] || "th";
    return n + t + " floor";
  };

  function sameBuilding(entry, id, street) {
    if (!entry || typeof entry !== "object") return false;
    if (id && entry.building && entry.building === id) return true;
    return !!(street && entry.address && L.streetKey(entry.address) === street);
  }

  L.statusFor = function (rec, statuses) {
    var out = { unit: null, building: null, siblings: [] };
    if (!statuses || typeof statuses !== "object") return out;
    var units = Array.isArray(statuses.units) ? statuses.units : [];
    var buildings = Array.isArray(statuses.buildings) ? statuses.buildings : [];
    var id = L.buildingId(rec), street = L.streetKey(rec && rec.address), u = L.listingUnit(rec);
    units.forEach(function (e) {
      // Hidden-address listings (e.g. Corcoran) are pinned by their feed path instead.
      if (e && e.listing) {
        if (rec && (rec.path || rec.url) === e.listing && !out.unit) out.unit = e;
        return;
      }
      if (!sameBuilding(e, id, street)) return;
      if (u && !out.unit && L.unitKey(e.unit) === u) out.unit = e;
      else if (!u || L.unitKey(e.unit) !== u) out.siblings.push(e);
    });
    for (var i = 0; i < buildings.length; i++) {
      if (sameBuilding(buildings[i], id, street)) { out.building = buildings[i]; break; }
    }
    return out;
  };

  // Siblings worth a line on the card: when the whole building is dropped, its dropped units add nothing.
  L.shownSiblings = function (st) {
    var sib = (st && Array.isArray(st.siblings)) ? st.siblings : [];
    if (!(st && st.building && st.building.state === "dropped")) return sib;
    return sib.filter(function (s) { return s.state !== "dropped"; });
  };

  L.stateOf = function (item) {
    var st = item && item.st;
    if (!st) return "none";
    if (st.unit && st.unit.state) return st.unit.state;
    if (st.building && st.building.state === "dropped") return "dropped";
    return "none";
  };

  function isDropped(item) { return L.stateOf(item) === "dropped"; }

  // "Sat, Nov 28, 12:15" / "Sun, Nov 29"; formatted in UTC so no timezone shifts the day.
  L.statusWhen = function (s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String((s && s.date) || ""));
    if (!m) return "";
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    var out = d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
    return s.time ? out + ", " + s.time : out;
  };

  // The colored strip on top of a StreetEasy card: {state, label, when, lines} or null.
  // state is a STATES key, or "building" for a neutral "Same building" strip.
  L.stripFor = function (st) {
    if (!st) return null;
    function day(s) { return L.statusWhen({ date: s.date }); }
    function short(s) { return "#" + s.unit + " " + (L.STATUS_LABELS[s.state] || s.state).toLowerCase() + " · " + day(s); }
    var us = st.unit, b = st.building, sib = L.shownSiblings(st), lines = [];
    if (us) {
      return { state: us.state, label: L.STATUS_LABELS[us.state] || us.state,
        when: day(us) + (us.time ? " · " + us.time : ""),
        lines: Array.isArray(us.notes) ? us.notes.slice() : [] };
    }
    sib.slice(0, 2).forEach(function (s) { lines.push(short(s)); });
    if (sib.length > 2) lines.push("+" + (sib.length - 2) + " more");
    if (b && b.state === "dropped") return { state: "dropped", label: "Building dropped", when: day(b), lines: lines };
    var repeat = b && sib.some(function (s) { return s.state === b.state && s.date === b.date; });
    if (b && !repeat) lines.push(b.name + " " + (L.STATUS_LABELS[b.state] || b.state).toLowerCase() + " · " + day(b));
    if (!lines.length) return null;
    return { state: "building", label: "Same building", when: lines[0], lines: lines.slice(1) };
  };

  L.statusCounts = function (items) {
    var c = {};
    items.forEach(function (i) { var k = L.stateOf(i); c[k] = (c[k] || 0) + 1; });
    return c;
  };

  // Compare nullable values ascending, nulls last.
  function cmpNullable(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function cmpNewest(a, b) {
    if (a.foundAt !== b.foundAt) return a.foundAt > b.foundAt ? -1 : 1;
    return a.order - b.order;
  }

  L.sortItems = function (items, sort, today) {
    var key = null;
    if (sort === "cheapest") key = function (i) { return i.rent; };
    else if (sort === "closest") key = function (i) { return i.walk; };
    else if (sort === "soonest") {
      key = function (i) {
        var a = L.availability(i, today);
        return a == null ? null : a === "now" ? "0" : "1" + a;
      };
    }
    return items.slice().sort(function (a, b) {
      var da = isDropped(a), db = isDropped(b);
      if (da !== db) return da ? 1 : -1;
      if (key) {
        var c = cmpNullable(key(a), key(b));
        if (c) return c;
      }
      return cmpNewest(a, b);
    });
  };

  L.areaCounts = function (items) {
    var map = {}, out = [];
    items.forEach(function (i) { map[i.area] = (map[i.area] || 0) + 1; });
    for (var name in map) out.push({ area: name, n: map[name] });
    out.sort(function (a, b) {
      return b.n - a.n || (a.area < b.area ? -1 : a.area > b.area ? 1 : 0);
    });
    return out;
  };

  var HASH_ORDER = ["tab", "type", "min", "max", "area", "walk", "avail", "found", "status", "fav", "sort"];

  L.toHash = function (state) {
    var D = L.DEFAULTS, parts = [];
    HASH_ORDER.forEach(function (k) {
      if (k === "area") {
        if (state.areas.length) parts.push("area=" + encodeURIComponent(state.areas.join(",")));
      } else if (state[k] !== undefined && state[k] !== D[k]) {
        parts.push(k + "=" + encodeURIComponent(state[k]));
      }
    });
    return parts.length ? "#" + parts.join("&") : "";
  };

  L.fromHash = function (hash, fallback) {
    var out = copy(fallback);
    var h = String(hash || "").replace(/^#/, "");
    if (!h) return out;
    if (h === "buildings" || h === "streeteasy") {
      out.tab = h;
      return out;
    }
    var raw = {};
    h.split("&").forEach(function (pair) {
      var i = pair.indexOf("=");
      if (i < 0) return;
      try {
        raw[pair.slice(0, i)] = decodeURIComponent(pair.slice(i + 1));
      } catch (e) { /* malformed escape: ignore this field */ }
    });
    if (has(["all", "streeteasy", "buildings"], raw.tab)) out.tab = raw.tab;
    if (has(["both", "studio", "1br"], raw.type)) out.type = raw.type;
    ["min", "max"].forEach(function (k) {
      if (raw[k] != null && /^\d+$/.test(raw[k]) && has(PRICE_STEPS, +raw[k])) out[k] = +raw[k];
    });
    if (raw.walk != null && has(["0", "10", "15", "20"], raw.walk)) out.walk = +raw.walk;
    if (raw.avail != null && /^(any|now|\d{4}-\d{2})$/.test(raw.avail)) out.avail = raw.avail;
    if (has(["any", "today", "3d"], raw.found)) out.found = raw.found;
    if (raw.status === "any" || raw.status === "none" || has(L.STATES, raw.status)) out.status = raw.status;
    if (has(["any", "yes"], raw.fav)) out.fav = raw.fav;
    if (has(["newest", "cheapest", "closest", "soonest"], raw.sort)) out.sort = raw.sort;
    if (raw.area != null) {
      var names = raw.area.split(",").filter(function (n) { return n; });
      if (names.length) out.areas = names;
    }
    return out;
  };

  // Hash alone decides the view, except for a bare URL or the legacy
  // #buildings / #streeteasy links, which keep the visitor's saved filters.
  L.initialState = function (hash, saved) {
    var h = String(hash || "").replace(/^#/, "");
    var keepSaved = !h || h === "buildings" || h === "streeteasy";
    return L.fromHash(hash, keepSaved && saved ? saved : L.DEFAULTS);
  };

  function money(n) {
    return "$" + String(n).replace(/\B(?=(\d{3})+$)/g, ",");
  }

  L.activeChips = function (state) {
    var D = L.DEFAULTS, chips = [];
    if (state.type !== D.type) {
      chips.push({ key: "type", label: state.type === "studio" ? "Studio" : "1BR" });
    }
    if (state.min !== D.min || state.max !== D.max) {
      var r = range(state);
      chips.push({ key: "price", label: money(r[0]) + "–" + money(r[1]) });
    }
    state.areas.forEach(function (a) { chips.push({ key: "area:" + a, label: a }); });
    if (state.walk !== D.walk) {
      chips.push({ key: "walk", label: "≤" + state.walk + " min walk" });
    }
    if (state.avail !== D.avail) {
      var label = "Available now";
      if (state.avail !== "now") {
        label = "By " + MONTHS[parseInt(state.avail.slice(5, 7), 10) - 1] + " " + state.avail.slice(0, 4);
      }
      chips.push({ key: "avail", label: label });
    }
    if (state.found !== D.found) {
      chips.push({ key: "found", label: state.found === "today" ? "Found today" : "Last 3 days" });
    }
    if (state.status && state.status !== D.status) {
      chips.push({ key: "status", label: state.status === "none" ? "Not contacted" : (L.STATUS_LABELS[state.status] || state.status) });
    }
    if (state.fav === "yes") chips.push({ key: "fav", label: "♥ Favorites" });
    return chips;
  };

  L.clearFilters = function (state) {
    var out = copy(L.DEFAULTS);
    out.tab = state.tab;
    out.sort = state.sort;
    return out;
  };

  // ---- Drop from the page: edits statuses.json in the feed repo ----

  var DROP_NOTE = "Dropped from the page";

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  // The statuses.json entry that will match this card: by building id, by street, or pinned by feed path.
  L.dropEntryFor = function (rec) {
    var id = L.buildingId(rec), u = L.listingUnit(rec), raw = rawUnit(rec).trim();
    var addr = String(rec.address || ""), hash = addr.indexOf("#");
    var street = (hash >= 0 ? addr.slice(0, hash) : addr).trim();
    if (u && id) {
      var e = { building: id };
      if (street) e.address = street;
      e.unit = raw;
      return e;
    }
    if (u && street) return { address: street, unit: raw };
    return { listing: rec.path || rec.url, address: addr.trim() || rec.area || "Unknown", unit: raw || "?" };
  };

  function base(statuses) {
    var s = statuses && typeof statuses === "object" ? clone(statuses) : {};
    if (!Array.isArray(s.units)) s.units = [];
    if (!Array.isArray(s.buildings)) s.buildings = [];
    return s;
  }

  L.applyDrop = function (statuses, rec, date) {
    var s = base(statuses), e = L.statusFor(rec, s).unit;
    if (e && e.state === "dropped") return s;
    if (e) {
      var undo = { state: e.state, date: e.date };
      if (e.time) undo.time = e.time;
      if (Array.isArray(e.notes)) undo.notes = e.notes.slice();
      e.undo = undo;
      e.state = "dropped";
      e.date = date;
      delete e.time;
      e.notes = (Array.isArray(e.notes) ? e.notes : []).concat([DROP_NOTE]);
      return s;
    }
    var n = L.dropEntryFor(rec);
    n.state = "dropped";
    n.date = date;
    n.notes = [DROP_NOTE];
    n.undo = "remove";
    s.units.push(n);
    return s;
  };

  L.applyUndo = function (statuses, rec) {
    var s = base(statuses), e = L.statusFor(rec, s).unit;
    if (!e || !e.undo) return s;
    if (e.undo === "remove") {
      s.units.splice(s.units.indexOf(e), 1);
      return s;
    }
    var u = e.undo;
    e.state = u.state;
    e.date = u.date;
    if (u.time) e.time = u.time; else delete e.time;
    if (u.notes) e.notes = u.notes; else delete e.notes;
    delete e.undo;
    return s;
  };

  // ---- Favorites: a top-level list in statuses.json ----
  L.favKey = function (rec) {
    if (!rec) return null;
    if (rec.path || rec.url) return rec.path || rec.url;
    return "unit:" + rec.building + "#" + rec.unit;
  };

  function favList(statuses) {
    return statuses && Array.isArray(statuses.favorites) ? statuses.favorites : [];
  }

  L.isFav = function (rec, statuses) {
    var k = L.favKey(rec);
    return favList(statuses).some(function (f) { return f && f.key === k; });
  };

  L.applyFav = function (statuses, rec, on, label, date) {
    var s = base(statuses), k = L.favKey(rec);
    if (!Array.isArray(s.favorites)) s.favorites = [];
    var i = -1;
    s.favorites.forEach(function (f, j) { if (i < 0 && f && f.key === k) i = j; });
    if (on && i < 0) s.favorites.push({ key: k, label: String(label || k), date: date });
    if (!on) s.favorites = s.favorites.filter(function (f) { return !(f && f.key === k); });
    return s;
  };

  L.canUndo = function (item) {
    return !!(item && item.st && item.st.unit && item.st.unit.undo);
  };

  L.textToB64 = function (text) {
    var bytes = new TextEncoder().encode(text), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  };

  L.b64ToText = function (b64) {
    var bin = atob(String(b64).replace(/\s/g, "")), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };

  L.GH_API = "https://api.github.com/repos/idrisalami/feed-7d2317d272/contents/statuses.json";

  function ghHeaders(token) {
    return { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" };
  }

  function ghFail(res) {
    var err = new Error("GitHub " + res.status);
    err.status = res.status;
    throw err;
  }

  L.ghRead = function (fetchFn, token) {
    return fetchFn(L.GH_API, { headers: ghHeaders(token), cache: "no-store" }).then(function (res) {
      if (!res.ok) ghFail(res);
      return res.json();
    }).then(function (j) {
      return { data: JSON.parse(L.b64ToText(j.content)), sha: j.sha };
    });
  };

  // Read, change, write. One retry when someone else wrote in between (409/422).
  L.ghSave = function (fetchFn, token, mutate, message) {
    function attempt(left) {
      return L.ghRead(fetchFn, token).then(function (cur) {
        var next = mutate(cur.data);
        if (JSON.stringify(next) === JSON.stringify(cur.data)) return cur.data;
        var body = { message: message, content: L.textToB64(JSON.stringify(next, null, 2) + "\n"), sha: cur.sha };
        var h = ghHeaders(token);
        h["Content-Type"] = "application/json";
        return fetchFn(L.GH_API, { method: "PUT", headers: h, body: JSON.stringify(body) }).then(function (res) {
          if (res.ok) return next;
          if ((res.status === 409 || res.status === 422) && left > 0) return attempt(left - 1);
          ghFail(res);
        });
      });
    }
    return attempt(1);
  };

  if (typeof module === "object" && module.exports) module.exports = L;
  else root.FeedLogic = L;
})(this);
