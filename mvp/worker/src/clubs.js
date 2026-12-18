// '오늘 서울' 골목: invite-code clubs where real shops extend together.
// One "clubs" DO for the app; storage keys split per code ("club:" + code),
// check-in tokens indexed as "token:" + token.
// Mirrors mvp/clubs.py; the server clock is the only time source.
import { locate } from "./geocode.js";
import QRCode from "qrcode/lib/browser.js";
import places from "../../places.json" with { type: "json" };

export const DEADLINE = 1260,
  OPEN = 1320,
  CLOSE = 1380,
  MORNING = 540;
// A night's date turns at 06:00 KST, so minutes run 360..1799 and an
// extension may end as late as 1800 (06:00 the next morning).
export const NIGHT_END = 1800;
export const LIMIT = 3,
  MAX_SHOPS = 30,
  MAX_BODY = 84 * 1024,
  MAX_CLUBS = 20000;
export const KEEP = 56,
  MAX_VISITS = 5000,
  SMALL = 3; // 8 weeks; sales hidden below 3 reports
const KST = 9 * 3600e3,
  TURN = 6 * 3600e3;
const MESSAGES = {
  403: "가게 키가 필요해요.",
  404: "골목을 찾을 수 없어요.",
  409: "상태가 바뀌었어요. 현재 화면을 확인해 주세요.",
  413: "요청이 너무 커요.",
  422: "입력값을 확인해 주세요.",
  429: "지금은 골목을 더 만들 수 없어요.",
};
// Why a QR check-in was refused, so the guest screen can say so (HTTP 409).
const REASONS = {
  early: "아직 방문 인증 시간이 아니에요.",
  late: "오늘 방문 인증 시간이 끝났어요.",
  closed: "이 가게는 오늘 연장 영업을 하지 않아요.",
  full: "오늘 방문 인증 인원이 다 찼어요.",
};
export class ClubError extends Error {
  constructor(status, reason) {
    super(REASONS[reason] ?? MESSAGES[status] ?? "요청을 처리할 수 없어요.");
    this.status = status;
    this.reason = reason;
  }
}
const need = (ok, status = 422, reason) => {
  if (!ok) throw new ClubError(status, reason);
};
const failure = (e) => ({
  detail: e.message,
  ...(e.reason ? { reason: e.reason } : {}),
});

// day: the night's date (KST minus 6 h); minute: since that date's 00:00 KST,
// so Saturday 00:30 is Friday's night at 1470.
export function clock(ms) {
  const iso = (t) => new Date(t).toISOString();
  const base = ms + KST - TURN;
  const now = iso(base);
  return {
    day: now.slice(0, 10),
    previous: iso(base - 86400e3).slice(0, 10),
    minute: Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16)) + 360,
    cutoff: iso(base - (KEEP - 1) * 86400e3).slice(0, 10),
  };
}

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keys = (v, wanted) =>
  object(v) &&
  Object.keys(v).length === wanted.length &&
  wanted.every((k) => Object.hasOwn(v, k));
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
function text(v, max, empty = false) {
  need(typeof v === "string" && !/[\u0000-\u001f\u007f]/.test(v));
  const s = v.trim().replace(/\s+/g, " ");
  need((empty || s.length > 0) && [...s].length <= max);
  return s;
}
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const CATEGORIES = ["food", "cafe", "bar", "shop", "culture", "other"];
const FIELDS = {
  update: ["kind", "day", "name", "menu", "address", "category"],
  join: ["kind", "name", "menu", "address", "last", "day"],
  joinOptional: ["mode", "start", "end", "category", "discount", "perk"],
  leave: ["kind", "day"],
  shutdown: ["kind", "day"],
  report: ["kind", "day", "count", "sales", "margin"],
};

export function parseCreate(v) {
  need(keys(v, ["area", "title"]) && typeof v.area === "string");
  need(Object.hasOwn(places, v.area));
  return { area: v.area, title: text(v.title, 30) };
}

// Keep JPEG scans and remove APP markers (including EXIF) and comments.
function cleanJPEG(bytes) {
  need(bytes[0] === 255 && bytes[1] === 216);
  const out = new Uint8Array(bytes.length);
  out.set(bytes.subarray(0, 2));
  let pos = 2,
    length = 2,
    frame = false,
    scan = false;
  const u16 = (i) => bytes[i] * 256 + bytes[i + 1];
  while (pos + 2 <= bytes.length) {
    need(bytes[pos] === 255);
    const mark = bytes[pos + 1];
    if (mark === 0xd9) {
      need(scan && pos + 2 === bytes.length);
      out.set(bytes.subarray(pos), length);
      return out.slice(0, length + 2);
    }
    const size = u16(pos + 2);
    let end = pos + 2 + size;
    need(size >= 2 && end <= bytes.length);
    if ((mark >= 0xe0 && mark <= 0xef) || mark === 0xfe) {
      pos = end;
      continue;
    }
    need([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd].includes(mark));
    if ([0xc0, 0xc1, 0xc2].includes(mark)) {
      need(!frame && size >= 11 && bytes[pos + 4] === 8);
      const h = u16(pos + 5),
        w = u16(pos + 7);
      need(h >= 1 && w === h && w <= 480);
      frame = true;
    }
    if (mark === 0xda) {
      need(frame && size >= 8);
      scan = true;
      const start = end;
      while (end + 1 < bytes.length) {
        if (bytes[end] !== 255) end++;
        else if (
          bytes[end + 1] === 0 ||
          (bytes[end + 1] >= 0xd0 && bytes[end + 1] <= 0xd7)
        )
          end += 2;
        else break;
      }
      need(end > start);
    }
    out.set(bytes.subarray(pos, end), length);
    length += end - pos;
    pos = end;
  }
  throw new ClubError(422);
}

function decodePhoto(data) {
  const jpeg =
    typeof data === "string" && data.startsWith("data:image/jpeg;base64,");
  const prefix = jpeg ? "data:image/jpeg;base64," : "data:image/webp;base64,";
  need(typeof data === "string" && data.startsWith(prefix));
  const raw = data.slice(prefix.length);
  need(raw.length <= 81920, 413);
  need(/^[A-Za-z0-9+/]+={0,2}$/.test(raw) && raw.length % 4 === 0);
  let decoded;
  try {
    decoded = atob(raw);
  } catch {
    throw new ClubError(422);
  }
  need(decoded.length <= 60 * 1024, 413);
  const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
  if (jpeg) return cleanJPEG(bytes);
  const d = new DataView(bytes.buffer);
  need(
    bytes.length >= 26 &&
      decoded.startsWith("RIFF") &&
      decoded.slice(8, 12) === "WEBP",
  );
  const size = d.getUint32(16, true);
  need(
    d.getUint32(4, true) + 8 === bytes.length &&
      size + 20 + (size % 2) === bytes.length,
  );
  let w, h;
  if (decoded.slice(12, 16) === "VP8 ") {
    need(size > 10 && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42);
    w = d.getUint16(26, true) & 16383;
    h = d.getUint16(28, true) & 16383;
  } else {
    need(decoded.slice(12, 16) === "VP8L" && bytes[20] === 47 && size > 5);
    w = (d.getUint32(21, true) & 16383) + 1;
    h = ((d.getUint32(21, true) >>> 14) & 16383) + 1;
  }
  need(w === h && w > 0 && w <= 480);
  return bytes;
}

function publicDetails(e) {
  return {
    ...locate(e.address),
    ...(e.image ? { photo: "/api/shop-photo/" + e.image } : {}),
  };
}
export function parseAction(v) {
  let image;
  if (
    object(v) &&
    ["join", "update"].includes(v.kind) &&
    Object.hasOwn(v, "photo")
  ) {
    image = v.photo === null ? null : decodePhoto(v.photo);
    v = { ...v };
    delete v.photo;
  }
  need(
    object(v) &&
      ["join", "update", "leave", "shutdown", "report"].includes(v.kind),
  );
  if (v.kind === "join") {
    const extra = FIELDS.joinOptional.filter((k) => Object.hasOwn(v, k));
    need(keys(v, [...FIELDS.join, ...extra]));
  } else need(keys(v, FIELDS[v.kind]));
  need(isDay(v.day));
  const out = { kind: v.kind, day: v.day };
  if (v.kind === "update") {
    need(CATEGORIES.includes(v.category));
    if (image !== undefined) out.photo = image;
    Object.assign(out, {
      name: text(v.name, 30),
      address: text(v.address, 80),
      menu: text(v.menu, 30),
      category: v.category,
    });
  }
  if (v.kind === "join") {
    if (image !== undefined) out.photo = image;
    const { mode = "group", start = OPEN, end = CLOSE, category = "food" } = v;
    need(["group", "solo", "regular"].includes(mode));
    // Regular hours are the shop's own: never defaulted.
    if (mode === "regular")
      need(Object.hasOwn(v, "start") && Object.hasOwn(v, "end"));
    need(CATEGORIES.includes(category));
    need(int(start, 0, NIGHT_END - 1) && int(end, 1, NIGHT_END));
    need(int(v.last, start + 1, end));
    // 오늘 밤 혜택: 할인율(0~50%)과 혜택 문구(20자)는 따로 적는다. 0과 빈 문구는 없음.
    const { discount = 0, perk = "" } = v;
    need(int(discount, 0, 50));
    out.discount = discount;
    out.perk = text(perk, 20, true);
    Object.assign(out, {
      name: text(v.name, 30),
      menu: text(v.menu, 30),
      address: text(v.address, 80),
      last: v.last,
      mode,
      category,
      start,
      end,
    });
  }
  if (v.kind === "report") {
    need(int(v.count, 0, 100000) && int(v.sales, 0, 1e9));
    need(int(v.margin, -30000000, v.sales) && !!v.sales === !!v.count);
    Object.assign(out, { count: v.count, sales: v.sales, margin: v.margin });
  }
  return out;
}

const same = (s) => s.toLowerCase().replace(/\s/g, "");
const ordered = (entries) =>
  Object.entries(entries).sort((a, b) => a[1].seq - b[1].seq);

// Legacy entries (no mode/start/end) are group 22:00-23:00.
const modeOf = (e) => e.mode ?? "group";
const startOf = (e) => e.start ?? OPEN;
const endOf = (e) => e.end ?? CLOSE;
const fromOf = (e) => e.from ?? startOf(e); // solo joined late: no earlier minutes
const dueOf = (e) => (modeOf(e) === "group" ? startOf(e) - 60 : e.last);
// A group application that missed its own deadline unconfirmed. Never revived.
const lapsed = (e, t) => e.status === "waiting" && t.minute >= dueOf(e);
const visible = (e) => e.status === "confirmed" && !e.dropped;
// A group application still gathering shops. It gets its QR on applying, so
// the counter screen can go up early; check-ins still need a confirmed run.
const pending = (e, t) => e.status === "waiting" && !lapsed(e, t);
const live = (e, t) =>
  t.minute < endOf(e) &&
  (visible(e) || (e.status === "waiting" && !lapsed(e, t)));
const interval = (e) => [fromOf(e), endOf(e)];
const categoryOf = (e) => e.category ?? "food";
// Guests often scan after ordering, so check-in runs from 30 minutes before
// the shop's own extension until 30 minutes after it ends (past midnight too).
const GRACE = 30;
const checkinWindow = (e) => [fromOf(e) - GRACE, endOf(e) + GRACE];
// null when a check-in on token day `day` is allowed now, else the reason.
function refusal(e, day, t) {
  const [from, until] = checkinWindow(e);
  const m =
    day === t.day
      ? t.minute
      : day === t.previous
        ? t.minute + 1440
        : day < t.day
          ? Infinity
          : -Infinity;
  if (m >= until) return "late";
  if (!visible(e)) return "closed";
  return m < from ? "early" : null;
}
const regularEnd = (e) => e.regular?.end ?? null;
// Tonight's offer, shown only with an extension (solo or group).
const offer = (e, f) =>
  f.mode === "regular"
    ? {}
    : {
        ...(e.discount ? { discount: e.discount } : {}),
        ...(e.perk ? { perk: e.perk } : {}),
      };
function setOffer(e, a) {
  delete e.discount;
  delete e.perk;
  if (a?.discount) e.discount = a.discount;
  if (a?.perk) e.perk = a.perk;
}
const regularFace = (e) => ({
  mode: "regular",
  start: e.regular.start,
  end: e.regular.end,
  last: e.regular.last,
});
// Merchant view: the extension plan, else the shop's own regular hours.
function face(e, t) {
  if (e.status === "closed" || e.dropped) return null;
  if (modeOf(e) !== "regular" && live(e, t))
    return {
      mode: modeOf(e),
      start: startOf(e),
      end: endOf(e),
      last: e.last,
      status: e.status,
    };
  return e.regular && t.minute < e.regular.last
    ? { ...regularFace(e), status: "regular" }
    : null;
}
// Guests: confirmed extensions until end, regular hours until last order.
function publicFace(e, t) {
  if (visible(e) && t.minute < endOf(e))
    return { mode: modeOf(e), start: startOf(e), end: endOf(e), last: e.last };
  if (
    e.regular &&
    e.status !== "closed" &&
    !e.dropped &&
    t.minute < e.regular.last
  )
    return regularFace(e);
  return null;
}
// Some minute m in [lo, hi) covered by >= LIMIT intervals (all three together).
function triple(ivs, lo = -Infinity, hi = Infinity) {
  for (const [a] of ivs) {
    const m = Math.max(a, lo);
    if (m < hi && ivs.filter(([x, y]) => x <= m && m < y).length >= LIMIT)
      return true;
  }
  return false;
}
const confirmedIvs = (entries) =>
  Object.values(entries).filter(visible).map(interval);
function operated(e, cap) {
  return e.status === "closed"
    ? e.at >= fromOf(e)
    : e.status === "confirmed" && cap >= fromOf(e);
}
const eligible = (night, hash) =>
  !!night.entries[hash] && operated(night.entries[hash], Infinity);

// Only a time interval covered by three actual participants can satisfy a pledge.
function settle(night, t) {
  const entries = Object.values(night.entries);
  const ivs = entries.filter((e) => live(e, t)).map(interval);
  for (const e of entries) {
    if (
      e.status === "waiting" &&
      !lapsed(e, t) &&
      triple(ivs, Math.max(t.minute, fromOf(e)), endOf(e))
    )
      e.status = "confirmed";
  }
  if (triple(confirmedIvs(night.entries), t.minute)) night.confirmed = true;
}

const publicShop = (e) => ({
  name: e.name,
  menu: e.menu,
  address: e.address,
  ...publicDetails(e),
  last: e.last,
});

export function view(club, code, hash, t) {
  const night = club.days[t.day] ?? { entries: {}, reports: {} };
  const all = ordered(night.entries);
  const list = all.map(([h, e]) => [h, e, face(e, t)]).filter(([, , f]) => f);
  const confirmed = triple(confirmedIvs(night.entries), t.minute);
  const expired = !confirmed && all.some(([, e]) => lapsed(e, t));
  const own = hash ? night.entries[hash] : undefined;
  const mine = !own
    ? "none"
    : own.status === "closed"
      ? "closed"
      : own.dropped || lapsed(own, t)
        ? "expired"
        : own.status;
  const before = club.days[t.previous];
  const old = hash ? before?.entries[hash] : undefined;
  const previous = old
    ? {
        day: t.previous,
        eligible: t.minute >= MORNING && eligible(before, hash),
        report: before.reports[hash] ?? null,
        mode: modeOf(old),
        start: startOf(old),
        end: endOf(old),
      }
    : null;
  return {
    code,
    title: club.title,
    area: club.area,
    day: t.day,
    minute: t.minute,
    confirmed,
    expired,
    count: list.length,
    mine,
    shops: list.map(([h, e, f]) => ({
      ...publicShop(e),
      category: categoryOf(e),
      mine: h === hash,
      ...f,
      ...offer(e, f),
      regularEnd: regularEnd(e),
      deadline: f.mode === "group" ? f.start - 60 : f.last,
      ...(h === hash && (e.status === "confirmed" || pending(e, t)) && e.token
        ? { checkin: e.token }
        : {}),
      // Only the owner sees how many guests checked in tonight.
      ...(h === hash ? { visits: e.visitors?.length ?? 0 } : {}),
    })),
    previous,
  };
}

export function step(club, hash, a, t) {
  if (a.kind === "report") {
    const night = club.days[t.previous];
    need(a.day === t.previous && t.minute >= MORNING, 409);
    need(night && eligible(night, hash) && !night.reports[hash], 409);
    night.reports[hash] = { sales: a.sales, count: a.count, margin: a.margin };
    return;
  }
  need(a.day === t.day, 409);
  for (const d of Object.keys(club.days))
    if (d < t.cutoff || d > t.day) delete club.days[d];
  const night = (club.days[t.day] ??= { seq: 0, entries: {}, reports: {} });
  const entries = night.entries,
    own = entries[hash];
  if (a.kind === "join" || a.kind === "update") {
    need(own?.status !== "closed", 409);
    need(own || Object.keys(entries).length < MAX_SHOPS, 409);
    const twin = same(a.name) + "|" + same(a.address);
    need(
      !Object.entries(entries).some(
        ([h, e]) => h !== hash && same(e.name) + "|" + same(e.address) === twin,
      ),
      409,
    );
    if (a.kind === "update") {
      need(own && t.minute < endOf(own), 409);
      Object.assign(own, {
        name: a.name,
        menu: a.menu,
        address: a.address,
        category: a.category,
      });
      return;
    }
    if (a.mode === "regular") {
      // Published as typed; never counts toward the 3-shop pledge.
      need(own?.status !== "confirmed" && t.minute < a.last, 409);
      const hours = { start: a.start, end: a.end, last: a.last };
      const base = own ?? { seq: night.seq++ };
      delete base.from;
      entries[hash] = {
        ...base,
        name: a.name,
        menu: a.menu,
        address: a.address,
        category: a.category,
        ...hours,
        mode: "regular",
        status: "regular",
        regular: hours,
      };
      setOffer(entries[hash]); // regular hours carry no offer
      settle(night, t);
      return;
    }
    if (own?.regular) {
      // Extension starts where the shop's own regular hours end.
      a = { ...a, start: own.regular.end };
      need(a.start < a.last && a.last <= a.end, 409);
    }
    const solo = a.mode === "solo";
    if (own?.dropped) {
      need(solo && t.minute < a.last, 409);
    } else if (own?.status === "confirmed") {
      need(modeOf(own) === a.mode && startOf(own) === a.start, 409);
      if (a.end > endOf(own)) {
        // 더 연장하기: a later end while the extension still runs. Status,
        // from and QR token stay, so the check-in window follows the new end.
        need(t.minute < endOf(own) && t.minute < a.last, 409);
        need(a.last >= own.last, 409);
      } else {
        // Same window: details only, before own deadline. Never shorter.
        need(endOf(own) === a.end, 409);
        need(t.minute < dueOf(own) && (!solo || t.minute < a.last), 409);
      }
    } else if (solo) {
      need(t.minute < a.last, 409); // solo: right away, until last order
    } else {
      need(t.minute < a.start - 60, 409); // group: 60 min before start
      need(!own || !lapsed(own, t), 409);
    }
    const base = own ?? { status: "waiting", seq: night.seq++ };
    if (base.status === "regular") base.status = "waiting";
    entries[hash] = {
      ...base,
      name: a.name,
      menu: a.menu,
      address: a.address,
      category: a.category,
      last: a.last,
      mode: a.mode,
      start: a.start,
      end: a.end,
    };
    const e = entries[hash];
    setOffer(e, a); // every join carries the current offer; missing clears it
    if (solo && (base.status !== "confirmed" || base.dropped)) {
      if (base.dropped) delete e.token; // a dropped run's QR stays blocked
      delete e.dropped;
      e.status = "confirmed";
      e.from = Math.max(a.start, t.minute);
      delete e.stop;
    } else if (!solo && base.status !== "confirmed") delete e.from;
  } else if (a.kind === "leave") {
    if (own?.status === "regular") {
      delete entries[hash]; // withdraw regular hours; no settlement involved
      return;
    }
    need(own && own.status === "waiting" && !lapsed(own, t), 409);
    if (own.regular) {
      // Pledge withdrawn; own regular hours stay.
      Object.assign(own, own.regular, { mode: "regular", status: "regular" });
      delete own.from;
      setOffer(own);
    } else delete entries[hash];
  } else {
    need(own && visible(own) && t.minute < endOf(own), 409);
    const m = t.minute;
    const before = confirmedIvs(entries);
    own.status = "closed";
    own.at = m;
    const after = confirmedIvs(entries);
    for (const e of Object.values(entries)) {
      if (!visible(e) || modeOf(e) !== "group") continue;
      const lo = Math.max(m, fromOf(e));
      if (triple(before, lo, endOf(e)) && !triple(after, lo, endOf(e))) {
        if (m < startOf(e)) e.status = "waiting";
        else e.dropped = true;
      }
    }
  }
  settle(night, t);
}

const hex = (bytes) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
export const storeHash = (code, key) => sha256(code + ":" + key);

// Public ids, confirmation flag and today's check-in tokens (legacy-safe).
export function ensure(club, t) {
  let changed = false;
  const tokens = [];
  if (!club.id) ((club.id = random(8)), (changed = true));
  const night = club.days[t.day];
  if (night) {
    for (const e of Object.values(night.entries))
      if (!e.id) ((e.id = random(8)), (changed = true));
    if (!night.confirmed && triple(confirmedIvs(night.entries)))
      ((night.confirmed = true), (changed = true));
    for (const [h, e] of ordered(night.entries))
      if ((visible(e) || pending(e, t)) && !e.token) {
        e.token = random(16);
        changed = true;
        tokens.push([e.token, t.day, h]);
      }
  }
  return [changed, tokens];
}

function nightStats(club, day, night, t) {
  const cap = day < t.day ? Infinity : t.minute;
  const ran = Object.values(night.entries).filter((e) => operated(e, cap));
  const solo = ran.filter((e) => modeOf(e) === "solo").length;
  const reports = Object.values(night.reports);
  const sum = (f) => reports.reduce((n, r) => n + f(r), 0);
  return {
    day,
    area: club.area,
    title: club.title,
    joined: Object.values(night.entries).filter((e) => modeOf(e) !== "regular")
      .length,
    confirmed: !!(night.confirmed || triple(confirmedIvs(night.entries))),
    operated: ran.length,
    solo,
    groupOperated: ran.length - solo,
    visits: Object.values(night.entries).reduce(
      (n, e) => n + (e.visitors?.length ?? 0),
      0,
    ),
    reported: reports.length,
    orders: sum((r) => r.count),
    sales: reports.length >= SMALL ? sum((r) => r.sales) : null,
    covered: sum((r) => (r.margin >= 0 ? 1 : 0)),
  };
}

// Runs inside the single RoomDO named "clubs".
// msg.op: create | club (default) | streets | stats | visit
export function clubRoom(storage, msg, ms) {
  const t = clock(ms);
  try {
    return storage.transactionSync(() => {
      const kv = storage.kv;
      const save = (code, club, tokens = []) => {
        kv.put("club:" + code, club);
        for (const [tok, day, hash] of tokens)
          kv.put("token:" + tok, { code, day, hash });
      };
      const all = () => [...kv.list({ prefix: "club:" })];
      const ok = (body) => ({ status: 200, body });
      if (msg.op === "photo") {
        const pic = kv.get("photo:" + msg.id);
        need(pic?.day === t.day, 404);
        return ok(pic.bytes);
      }
      if (msg.op === "streets") {
        const streets = [];
        for (const [key, club] of all()) {
          const night = club.days[t.day];
          // Public: confirmed extensions until their end, regular hours
          // (typed by the shop itself) until last order.
          const open = night
            ? ordered(night.entries)
                .map(([, e]) => [e, publicFace(e, t)])
                .filter(([, f]) => f)
            : [];
          if (!open.length) continue;
          const [dirty, tokens] = ensure(club, t);
          if (dirty) save(key.slice(5), club, tokens);
          streets.push({
            id: club.id,
            area: club.area,
            title: club.title,
            groupConfirmed: triple(confirmedIvs(night.entries), t.minute),
            shops: open.map(([e, f]) => ({
              id: e.id,
              ...publicShop(e),
              category: categoryOf(e),
              ...f,
              ...offer(e, f),
              regularEnd: regularEnd(e),
            })),
          });
        }
        return ok({ day: t.day, minute: t.minute, streets });
      }
      if (msg.op === "stats") {
        const days = [];
        for (const [, club] of all())
          for (const [day, night] of Object.entries(club.days))
            if (
              day >= t.cutoff &&
              day <= t.day &&
              Object.keys(night.entries).length
            )
              days.push(nightStats(club, day, night, t));
        const k = (x) => [x.day, x.area, x.title].join("\u0000");
        days.sort((a, b) => (k(a) < k(b) ? 1 : k(a) > k(b) ? -1 : 0));
        return ok({ day: t.day, minute: t.minute, days });
      }
      if (msg.op === "visit") {
        const ref = kv.get("token:" + msg.token);
        need(ref, 404);
        const club = kv.get("club:" + ref.code);
        const night = club?.days[ref.day];
        const e = night?.entries[ref.hash];
        need(e && e.token === msg.token, 404);
        const why = refusal(e, ref.day, t);
        if (!msg.visitor) {
          const [from, until] = checkinWindow(e);
          return ok({
            name: e.name,
            menu: e.menu,
            category: categoryOf(e),
            day: ref.day,
            last: e.last,
            start: startOf(e),
            end: endOf(e),
            minute: t.minute,
            from,
            until,
            ...offer(e, { mode: modeOf(e) }),
            // Display only: an application not confirmed yet. POST still
            // refuses it as "closed".
            state:
              why === "closed" && ref.day === t.day && pending(e, t)
                ? "waiting"
                : (why ?? "open"),
          });
        }
        need(!why, 409, why);
        const seen = (e.visitors ??= []);
        const again = seen.includes(msg.visitor);
        if (!again) {
          need(seen.length < MAX_VISITS, 409, "full");
          seen.push(msg.visitor);
          save(ref.code, club);
        }
        return ok(again ? { ok: true, again: true } : { ok: true });
      }
      const key = "club:" + msg.code;
      let club = kv.get(key);
      if (msg.create) {
        need(!club, 409);
        const count = kv.get("count") ?? 0;
        need(count < MAX_CLUBS, 429);
        kv.put("count", count + 1);
        kv.put(key, { ...msg.create, id: random(8), days: {} });
        return ok({ code: msg.code });
      }
      need(club, 404);
      let changed = false;
      if (msg.input) {
        if (msg.input.kind !== "report") {
          for (const [day, night] of Object.entries(club.days)) {
            if (day >= t.day) continue;
            for (const entry of Object.values(night.entries)) {
              if (entry.image) {
                kv.delete("photo:" + entry.image);
                delete entry.image;
              }
            }
          }
        }
        const old = club.days[t.day]?.entries[msg.hash]?.image;
        step(club, msg.hash, msg.input, t);
        const a = msg.input;
        const kept = club.days[t.day]?.entries[msg.hash];
        if (
          a.photo !== undefined ||
          a.kind === "shutdown" ||
          (a.kind === "leave" && !kept)
        ) {
          if (old) kv.delete("photo:" + old);
          const e = club.days[t.day].entries[msg.hash];
          if (e) {
            delete e.image;
            if (a.photo) {
              e.image = random(16);
              kv.put("photo:" + e.image, { day: t.day, bytes: a.photo });
            }
          }
        }
        changed = true;
        for (const [k, ref] of kv.list({ prefix: "token:" }))
          if (ref.code === msg.code && ref.day < t.cutoff) kv.delete(k);
      }
      const [dirty, tokens] = ensure(club, t);
      if (changed || dirty) save(msg.code, club, tokens);
      return ok(view(club, msg.code, msg.hash, t));
    });
  } catch (e) {
    if (e instanceof ClubError) return { status: e.status, body: failure(e) };
    throw e;
  }
}

async function body(request) {
  need(Number(request.headers.get("Content-Length") ?? 0) <= MAX_BODY, 413);
  const decoder = new TextDecoder();
  let raw = "",
    size = 0;
  if (request.body)
    for await (const chunk of request.body) {
      size += chunk.length;
      need(size <= MAX_BODY, 413);
      raw += decoder.decode(chunk, { stream: true });
    }
  raw += decoder.decode();
  need(size <= 2048 || raw.includes('"photo"'), 413);
  try {
    return JSON.parse(raw);
  } catch {
    throw new ClubError(422);
  }
}

const HEX32 = /^[0-9a-f]{32}$/;
export const clubPaths =
  /^\/api\/(clubs(\/[^/]*)?|streets|club-stats|visit-code\/[^/]*|visit-qr\/[^/]*|shop-photo\/[^/]*)$/;

export async function clubFetch(request, env, url) {
  let status = 200,
    out,
    qr = null;
  try {
    const path = url.pathname;
    const post = request.method === "POST";
    const get = request.method === "GET" || request.method === "HEAD";
    const origin = request.headers.get("Origin");
    need(!post || !origin || origin === url.origin, 403);
    let msg;
    const visit = path.match(/^\/api\/visit-(code|qr)\/([^/]+)$/);
    if (path.startsWith("/api/shop-photo/")) {
      const id = path.split("/").pop();
      need(get && HEX32.test(id), 404);
      msg = { op: "photo", id };
    } else if (path === "/api/streets" || path === "/api/club-stats") {
      need(get, 405);
      msg = { op: path === "/api/streets" ? "streets" : "stats" };
    } else if (visit) {
      need(get || (post && visit[1] === "code"), 405);
      const token = visit[2];
      need(HEX32.test(token), 404);
      msg = { op: "visit", token };
      if (post) {
        const v = await body(request);
        need(
          keys(v, ["visitor"]) &&
            typeof v.visitor === "string" &&
            HEX32.test(v.visitor),
        );
        msg.visitor = (await sha256(token + ":" + v.visitor)).slice(0, 20);
      }
      if (visit[1] === "qr") qr = token;
    } else {
      const m = path.match(/^\/api\/clubs(?:\/([^/]+))?$/);
      need(m, 404);
      need(post || (m[1] && get), 405);
      const key = request.headers.get("X-Store-Key");
      need(key === null || HEX32.test(key));
      if (!m[1]) {
        const create = parseCreate(await body(request));
        msg = { code: random(8), create };
      } else {
        need(/^[0-9a-f]{16}$/.test(m[1]), 404);
        msg = { code: m[1], hash: key && (await storeHash(m[1], key)) };
        if (post) {
          need(key, 403);
          msg.input = parseAction(await body(request));
        }
      }
    }
    ({ status, body: out } = await env.ROOM_DO.getByName("clubs").club(msg));
  } catch (e) {
    status = e instanceof ClubError ? e.status : 503;
    out =
      e instanceof ClubError ? failure(e) : { detail: "Service unavailable" };
  }
  const headers = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  };
  if (url.pathname.startsWith("/api/shop-photo/") && status === 200) {
    return new Response(out, {
      headers: {
        ...headers,
        "Content-Type": out[0] === 255 ? "image/jpeg" : "image/webp",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (qr && status === 200) {
    const svg = await QRCode.toString(
      "https://" + url.host + "/map?checkin=" + qr,
      { type: "svg", width: 512, margin: 4 },
    );
    return new Response(svg, {
      headers: { ...headers, "Content-Type": "image/svg+xml" },
    });
  }
  return Response.json(out, { status, headers });
}
