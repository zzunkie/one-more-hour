import { DurableObject } from "cloudflare:workers";
import QRCode from "qrcode/lib/browser.js";
import bundle from "./bundle.json";
import { CityCache, validCode } from "./city.js";
import { clubFetch, clubPaths, clubRoom } from "./clubs.js";
import {
  action,
  check,
  id,
  Invalid,
  live,
  openings,
  snapshot,
  validArea,
  validId,
} from "./room.js";

const pages = new Set(["/", "/merchant", "/map", "/district", "/control", "/try"]);
const city = (env) => env.CITY_CACHE_DO.getByName("seoul");

export class CityCacheDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.cache = new CityCache(ctx.storage.kv, bundle);
  }
  async current(wait) {
    const result = this.cache.get(this.env.NIGHT_SEOUL_KEY?.trim(), wait);
    if (this.cache.pending) this.ctx.waitUntil(this.cache.pending);
    return result;
  }
  async place(code) {
    const pending = this.cache.place(this.env.NIGHT_SEOUL_KEY?.trim(), code);
    this.ctx.waitUntil(pending.catch(() => null));
    return pending;
  }
}

export class RoomDO extends DurableObject {
  // '오늘 서울' clubs/streets/visits live in one instance named "clubs".
  club(msg) {
    return clubRoom(this.ctx.storage, msg, Date.now());
  }
  async state(input, qr) {
    const { storage } = this.ctx;
    try {
      const a = input === undefined ? null : action(input, qr);
      // No upstream HTTP in the room transaction. Re-read after the RPC so a
      // concurrent check-in cannot be lost between reading and committing.
      const needsCity =
        live(storage.kv.get("room")) ||
        (a?.kind === "scenario" && a.scenario === "live");
      const observations = needsCity
        ? await city(this.env).current(false)
        : null;
      const state = storage.transactionSync(() =>
        snapshot(storage.kv, a, qr, observations),
      );
      return { status: 200, body: qr ? { checked: true } : state };
    } catch (e) {
      if (e instanceof Invalid)
        return { status: e.status, body: { detail: e.message } };
      throw e;
    }
  }
}

function json(value, status = 200) {
  return Response.json(value, { status });
}
async function handle(request, env, url, room, input) {
  const path = url.pathname,
    q = url.searchParams,
    method = request.method;
  const get = method === "GET" || method === "HEAD";
  const post = method === "POST";
  if (get && pages.has(path))
    return env.ASSETS.fetch(new URL("/index.html", url));
  if (get && path === "/checkin")
    return new Response(bundle.checkinHtml, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  if (get && path === "/api/events") return new Response(null, { status: 204 });
  if (get && path === "/api/validation") return json(bundle.validation);
  if (get && path === "/api/city") {
    const refresh = (q.get("refresh") ?? "1").toLowerCase();
    check(
      [
        "0",
        "1",
        "false",
        "true",
        "off",
        "on",
        "no",
        "yes",
        "y",
        "n",
        "t",
        "f",
      ].includes(refresh),
    );
    return json(
      await city(env).current(
        ["1", "true", "on", "yes", "y", "t"].includes(refresh),
      ),
    );
  }
  if (get && path === "/api/places") return json(bundle.poi);
  const poi = get && path.match(/^\/api\/city\/([^/]+)$/);
  if (poi) {
    // Validate before the Durable Object so bad codes never reach upstream.
    check(validCode(bundle.poi, poi[1]), 404);
    return json(await city(env).place(poi[1]));
  }
  if (
    (get && path === "/api/lan") ||
    (post && ["/api/lan/start", "/api/lan/stop"].includes(path))
  )
    return json({
      enabled: true,
      public: true,
      url: url.origin + "/checkin",
      seconds: 0,
    });
  if (path.startsWith("/api/push/"))
    return json({
      enabled: false,
      inApp: true,
      message: "화면에서 예보를 알려요.",
    });

  const open = path.match(/^\/api\/open\/([^/]+)$/);
  const qr = path.match(/^\/api\/qr\/([^/]+)$/);
  const visit = path === "/check";
  if (
    (get && (path === "/api/state" || open || qr)) ||
    (post && (path === "/api/action" || visit))
  ) {
    const area = open ? open[1] : q.get("area");
    if (open || qr) check(validArea(area));
    if (qr)
      check(
        /^-?\d+$/.test(qr[1]) &&
          q.has("run") &&
          /^-?\d+$/.test(q.get("en") ?? "0"),
      );
    const { body, status } = await env.ROOM_DO.getByName(room).state(
      input,
      visit,
    );
    if (status !== 200) return json(body, status);
    if (open) return json(openings(body, area));
    if (qr) {
      const shop = Number(qr[1]),
        n = body.nights[area];
      check(
        n.run === q.get("run") && n.confirmed && n.joined.includes(shop),
        409,
      );
      const params = new URLSearchParams({
        visit: shop,
        area,
        run: n.run,
        room,
        en: Number(q.get("en")) ? 1 : 0,
      });
      const svg = await QRCode.toString(url.origin + "/checkin?" + params, {
        type: "svg",
        width: 512,
        margin: 4,
      });
      return new Response(svg, {
        headers: { "Content-Type": "image/svg+xml" },
      });
    }
    return json(body);
  }
  return json({ detail: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/sw.js")
      return env.ASSETS.fetch(new URL("/static/sw.js", url));
    if (path === "/favicon.ico") return new Response(null, { status: 204 });
    if (clubPaths.test(path)) return clubFetch(request, env, url);
    const cookie = request.headers
      .get("Cookie")
      ?.match(/(?:^|;\s*)night_room=([0-9a-f]{16})(?=;|$)/)?.[1];
    const override = url.searchParams.get("room");
    let targeted = validId(override);
    let room = targeted ? override : (cookie ?? id());
    let response;
    try {
      const origin = request.headers.get("Origin");
      if (request.method === "POST" && origin && origin !== url.origin)
        return new Response(null, { status: 403 });
      let input;
      if (
        request.method === "POST" &&
        ["/api/action", "/check"].includes(path)
      ) {
        input = await request.json().catch(() => null);
        check(input && typeof input === "object");
      }
      // QR links target the issuing room for this operation only. Scanning
      // someone else's QR must not replace the phone's own presentation cookie.
      if (path === "/check" && input?.room != null) {
        check(validId(input.room) && (!override || input.room === override));
        room = input.room;
        targeted = true;
      }
      response = await handle(request, env, url, room, input);
    } catch (e) {
      response =
        e instanceof Invalid
          ? json({ detail: e.message }, e.status)
          : json({ detail: "Service unavailable" }, 503);
    }
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("Referrer-Policy", "no-referrer");
    if (room && room !== cookie && (pages.has(path) || (!cookie && !targeted)))
      headers.set(
        "Set-Cookie",
        "night_room=" +
          room +
          "; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400" +
          (url.protocol === "https:" ? "; Secure" : ""),
      );
    return new Response(request.method === "HEAD" ? null : response.body, {
      status: response.status,
      headers,
    });
  },
};
