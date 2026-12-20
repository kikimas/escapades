// Petits outils partagés
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const ico = (id, cls = "") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;

export const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 0 });
export const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
export const km = v => nf1.format(v) + " km";

export function mins(m) {
  if (m == null) return "?";
  m = Math.round(m);
  if (m < 60) return m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  return h + " h" + (r ? " " + String(r).padStart(2, "0") : "");
}
// Temps de marche : 4,2 km/h et +1 h par 400 m de dénivelé positif, arrondi au quart d'heure
export const walkMin = (k, up) => Math.max(15, Math.round(((k / 4.2) * 60 + (up / 400) * 60) / 15) * 15);
// Effort : 1 facile, 2 modéré, 3 soutenu
export const effort = (k, up) => { const s = k + up / 80; return s <= 8 ? 1 : s <= 15 ? 2 : 3; };
export const EFFORT = ["", "Facile", "Modéré", "Soutenu"];

export function hav(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const la1 = a[1] * r, la2 = b[1] * r, dla = la2 - la1, dlo = (b[0] - a[0]) * r;
  const h = Math.sin(dla / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dlo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Dates locales (jamais toISOString)
export function today() { return ymd(new Date()); }
export function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
export function parseYmd(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); }
export const fmtDate = (s, o = { day: "numeric", month: "long", year: "numeric" }) => s ? parseYmd(s).toLocaleDateString("fr-FR", o) : "";
export function seasonOf(d = new Date()) { const m = d.getMonth(); return m < 2 || m === 11 ? "hiver" : m < 5 ? "printemps" : m < 8 ? "ete" : "automne"; }
export const SEASON_L = { printemps: "printemps", ete: "été", automne: "automne", hiver: "hiver" };

// Lever et coucher du soleil (algorithme NOAA simplifié), heure locale
export function sunTimes(date, lat, lon) {
  const rad = Math.PI / 180, d0 = new Date(date.getFullYear(), 0, 1);
  const N = Math.floor((date - d0) / 864e5) + 1;
  const out = {};
  for (const [k, rise] of [["rise", true], ["set", false]]) {
    const lngHour = lon / 15, t = N + ((rise ? 6 : 18) - lngHour) / 24;
    const M = 0.9856 * t - 3.289;
    let L = M + 1.916 * Math.sin(M * rad) + 0.020 * Math.sin(2 * M * rad) + 282.634; L = (L + 360) % 360;
    let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad; RA = (RA + 360) % 360;
    RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
    const sinDec = 0.39782 * Math.sin(L * rad), cosDec = Math.cos(Math.asin(sinDec));
    const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
    if (cosH > 1 || cosH < -1) return null;
    let H = rise ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad; H /= 15;
    const T = H + RA - 0.06571 * t - 6.622;
    const UT = ((T - lngHour) % 24 + 24) % 24;
    const u = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0) + UT * 36e5);
    out[k] = u;
  }
  return out;
}
export const hm = d => d ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ") : "";

// Stockage tolérant aux navigateurs qui le refusent
export const store = {
  ok: true,
  get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { this.ok = false; return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); this.ok = true; return true; } catch (e) { this.ok = false; return false; } }
};

export function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}

let toastT;
export function toast(msg, action, fn) {
  const t = $("#toast"), b = $("#toast-a");
  $("#toast-t").textContent = msg; t.hidden = false;
  b.hidden = !action; if (action) { b.textContent = action; b.onclick = () => { t.hidden = true; fn(); }; }
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), action ? 6000 : 2800);
}
export function confirmBox(msg) {
  return new Promise(res => {
    const d = $("#dialog"); $("#dlg-t").textContent = msg; d.hidden = false; $("#dlg-yes").focus();
    const done = v => { d.hidden = true; $("#dlg-yes").onclick = $("#dlg-no").onclick = null; res(v); };
    $("#dlg-yes").onclick = () => done(true); $("#dlg-no").onclick = () => done(false);
    d.onkeydown = e => { if (e.key === "Escape") done(false); };
  });
}
export const debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
