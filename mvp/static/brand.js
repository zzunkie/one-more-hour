// 한 시간 더 브랜드 요소: 달 시계 마크와 글자 워드마크, 공용 아이콘, 키보드 포커스 표시
export const wordmark = (href = "", extra = "") =>
  `${href ? `<a class="wm" href="${href}" ${extra}>` : `<span class="wm" ${extra}>`}<img class="mk" src="/static/art/mark-96.webp" alt="" width="28" height="28"><span>한 시간 <em>더</em></span>${href ? "</a>" : "</span>"}`;

const paths = {
  next: "M9 5l7 7-7 7",
  down: "M6 9l6 6 6-6",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M6 18 18 6",
  redo: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  share: "M12 15V3m-5 5 5-5 5 5M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  pin: "M12 21s-7-6.1-7-11.5a7 7 0 1 1 14 0C19 14.9 12 21 12 21zM14.5 9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
  search: "M20 20l-4-4M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  store: "M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  locate: "M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 2v3M12 19v3M2 12h3M19 12h3",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  people: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a3.5 3.5 0 0 0-3-3.5M15.5 4.2a3 3 0 0 1 0 5.6",
  pause: "M8 5v14M16 5v14",
  route: "M3 11l18-8-8 18-2-8z",
  wifi: "M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.1-2.8M19 12.9a10 10 0 0 0-2.4-1.8M1.6 9a15 15 0 0 1 4.6-2.9M22.4 9a15 15 0 0 0-11.1-3.8M12 20h.01",
};
export const icon = (k, size = 20, sw = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" d="${paths[k]}"/></svg>`;

// 진동 피드백(지원 기기만)
export const haptic = (ms = 12) => {
  try {
    navigator.vibrate?.(ms);
  } catch {}
};

// 숫자가 차오르는 연출
export function countUp(el, to, { ms = 700, format = (v) => v.toLocaleString("ko-KR") } = {}) {
  if (!el || !Number.isFinite(to)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - start) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = format(Math.round(to * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// 키보드로 움직일 때만 포커스 위치를 보여 준다
addEventListener("keydown", (e) => {
  if (e.key === "Tab") document.documentElement.classList.add("kbd");
});
addEventListener("pointerdown", () => document.documentElement.classList.remove("kbd"));

// 연결이 끊기면 상단에 작게 알린다
const offline = document.createElement("div");
offline.className = "offline";
offline.setAttribute("role", "status");
offline.innerHTML = `${icon("wifi", 16)}<span>연결이 끊겼어요. 다시 연결되면 자동으로 갱신해요.</span>`;
document.body.append(offline);
const sync = () => document.body.classList.toggle("is-offline", !navigator.onLine);
addEventListener("online", sync);
addEventListener("offline", sync);
sync();

// 메뉴 이름에 맞는 기본 사진 (사장님이 사진을 올리지 않은 가게)
const FOOD = [
  [/찌개|전골|탕|찜/, "jjigae"],
  [/우동|국수|면|라멘|칼국수|냉면|소바/, "udon"],
  [/전$|파전|빈대떡|부침|녹두/, "jeon"],
  [/국밥|해장|곰탕|설렁탕|순대국/, "gukbap"],
  [/삼겹|고기|구이|갈비|곱창|막창|목살/, "grill"],
  [/치킨|닭|호프|맥주/, "chicken"],
  [/떡볶이|분식|튀김|김밥|순대/, "tteokbokki"],
];
export const foodPhoto = (menu = "") => {
  const hit = FOOD.find(([re]) => re.test(menu));
  return `/static/art/photo/food-${hit ? hit[1] : "pub"}.webp`;
};
// 음식점·술집이 아닌 업종은 메뉴 사진 대신 가게 외관 사진을 쓴다
const FRONT = { cafe: "store-2", shop: "store-1", culture: "store-3", other: "store-1" };
export const shopPhoto = (shop) => shop?.photo || (FRONT[shop?.category] ? `/static/art/photo/${FRONT[shop.category]}.webp` : foodPhoto(shop?.menu || ""));

// 사진을 480px 정사각형 WebP로 줄여 data URL로 돌려준다 (60KiB 이하)
export async function squarePhoto(file, size = 480) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = "#0A1020";
  g.fillRect(0, 0, size, size);
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  // WebP를 먼저 쓰고, WebP를 만들지 못하는 브라우저(iPhone Safari)는 JPEG로 보낸다.
  // 캔버스에 새로 그려 내보내므로 원본의 EXIF·GPS는 따라가지 않는다.
  for (const q of [0.82, 0.7, 0.58, 0.46]) {
    const url = simpleWebp(c.toDataURL("image/webp", q)) || jpegUrl(c.toDataURL("image/jpeg", q));
    if (url && url.length * 0.75 < 60000) return url;
  }
  throw new Error("too large");
}
const jpegUrl = (url) => (typeof url === "string" && url.startsWith("data:image/jpeg;base64,") ? url : "");
// 기기에 보관한 내 가게 사진(서버가 받는 형식)만 돌려준다.
export const devicePhoto = (url) => simpleWebp(url) || jpegUrl(url);

// 브라우저가 붙이는 VP8X·ALPH 같은 확장 청크를 빼고 VP8/VP8L 한 덩어리만 남긴 WebP로 바꾼다.
// 서버는 이 기본 형식만 받는다. WebP가 아니거나 영상 청크가 없으면 ""를 돌려준다.
export function simpleWebp(url) {
  if (typeof url !== "string" || !url.startsWith("data:image/webp;base64,")) return "";
  let bin;
  try {
    bin = atob(url.slice(url.indexOf(",") + 1));
  } catch {
    return "";
  }
  if (bin.slice(0, 4) !== "RIFF" || bin.slice(8, 12) !== "WEBP") return "";
  const u32 = (i) => (bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0;
  const le = (n) => String.fromCharCode(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
  for (let i = 12; i + 8 <= bin.length; ) {
    const id = bin.slice(i, i + 4);
    const size = u32(i + 4);
    const end = i + 8 + size + (size % 2);
    if (end > bin.length) return "";
    if (id === "VP8 " || id === "VP8L") {
      const chunk = bin.slice(i, end);
      return "data:image/webp;base64," + btoa("RIFF" + le(4 + chunk.length) + "WEBP" + chunk);
    }
    i = end;
  }
  return "";
}
