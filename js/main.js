// Escapades : application principale
import { S, R } from "../data/places.js";
import { $, $$, esc, ico, nf0, nf1, km, mins, walkMin, effort, EFFORT, hav, today, ymd, parseYmd, fmtDate, seasonOf, SEASON_L,
  sunTimes, hm, store, download, toast, confirmBox, debounce, norm } from "./util.js";
import { MapCtl, BASEMAPS } from "./map.js";
import { drawProfile, pointAt, distOf, sparkline } from "./profile.js";

const ALLS = ["printemps", "ete", "automne", "hiver"];
const TH = {
  patrimoine: "Patrimoine", villages: "Villes et villages", legendes: "Légendes", guerre: "1944",
  cote: "Côte", nature: "Nature", terroir: "Tables et terroir", rando: "Randos"
};
const ST = { ok: ["Vérifié", "i-check"], warn: ["Point à surveiller", "i-alert"], check: ["Infos à revérifier", "i-info"] };
const KIND = { officiel: ["Tracé officiel", "off"], osm: ["Sentier balisé OSM", "osm"], propose: ["Boucle proposée", "prop"] };
const CAEN = [-0.3630, 49.1860];

// ---------- Données ----------
const [GEO, WALKS, TRACES, PHOTOS] = await Promise.all(["geo", "walks", "traces", "photos"].map(n =>
  fetch(`data/${n}.json`).then(r => r.ok ? r.json() : {}).catch(() => ({}))));

R.forEach(r => { r.t = "rando"; r.rando = 1; r.seasons = r.seasons || ALLS; r.wx = "air"; });
const ITEMS = [...S, ...R];
ITEMS.forEach((x, i) => {
  const g = GEO[x.id] || {}; x.lat = g.lat; x.lon = g.lon; x.min = g.min; x.gm = g.gm; x.ll = [g.lon, g.lat];
  x.n = i < S.length ? i + 1 : null; x.kind = i < S.length ? "lieu" : "rando";
  const w = WALKS[x.id]; x.traces = w ? w.traces.filter(t => TRACES[t.t]).map(t => ({ ...TRACES[t.t], near: t.near })) : []; x.milieu = w?.milieu || x.type;
  x.photo = PHOTOS[x.id]?.img ? PHOTOS[x.id] : null;
  x.search = norm([x.name, x.place, x.why, x.story, x.walk?.n, TH[x.t]].join(" "));
  if (x.kind === "rando" && x.traces[0]) { const t = x.traces[0]; x.dur = (walkMin(t.km, t.up) / 60) + .5; x.durL = mins(walkMin(t.km, t.up)) + " de marche"; }
});
const BY = Object.fromEntries(ITEMS.map(x => [x.id, x]));
const route = x => `#${x.kind === "rando" ? "rando" : "lieu"}-${x.id}`;

// ---------- Carnet ----------
const KEY = "escapades.carnet.v1";
let LOG = store.get(KEY, {}); if (!LOG || typeof LOG !== "object" || Array.isArray(LOG)) LOG = {};
const isDone = id => !!LOG[id]?.done;
function saveLog() { if (!store.set(KEY, LOG)) toast("Ce navigateur refuse la sauvegarde locale : exporte ton carnet."); refreshAfterLog(); }

// ---------- Couleurs (résolues depuis le CSS, clair ou sombre) ----------
function cssColor(v) { const e = document.createElement("i"); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }
function colors() {
  const themes = {}; for (const t of Object.keys(TH)) themes[t] = cssColor("--c-" + t);
  return { themes, rando: cssColor("--c-rando"), done: cssColor("--grass"), trace: "#d9452f" };
}

// ---------- Carte ----------
const map = new MapCtl($("#map"), {
  colors,
  onPick: id => { location.hash = route(BY[id]); sheet("mid"); },
  onTracePick: (id) => { location.hash = route(BY[id]); sheet("mid"); },
  onHover: h => hover(h)
});
let view = "explorer", lastList = "explorer", current = null, curTrace = null, prof = null;
const filt = { theme: "", q: "", sort: store.get("escapades.sort", "drive") };

function placeFeatures(pred = () => true, dimNotDone = false) {
  return ITEMS.filter(x => x.lat && pred(x)).map(x => ({
    type: "Feature", geometry: { type: "Point", coordinates: x.ll },
    properties: { id: x.id, t: x.t, name: x.name, done: isDone(x.id), dim: dimNotDone, color: colors().themes[x.t] }
  }));
}
function traceFeatures(list) {
  let n = 0; return list.flatMap(x => x.traces.slice(0, 1).map(t => ({ type: "Feature", id: ++n, geometry: { type: "MultiLineString", coordinates: t.lines }, properties: { owner: x.id, slug: t.slug } })));
}
function doneTraceFeatures() {
  return ITEMS.filter(x => isDone(x.id) && x.traces.length && (x.kind === "rando" || LOG[x.id]?.walk)).map(x => {
    const t = x.traces.find(t => t.slug === LOG[x.id].trace) || x.traces[0];
    return { type: "Feature", geometry: { type: "MultiLineString", coordinates: t.lines }, properties: {} };
  });
}
function syncMap() {
  if (!map.map) return;
  let pred = () => true, dim = false, traces = ITEMS.filter(x => x.traces.length);
  if (view === "explorer") pred = x => matchesExplorer(x);
  if (view === "randos") { pred = x => rScope() === "all" ? x.traces.length : x.kind === "rando"; traces = randoList(); }
  if (view === "carnet") { dim = true; traces = []; }
  if (view === "surprise") { const p = new Set(drawPool().map(x => x.id)); pred = x => p.has(x.id); }
  if (view === "detail") pred = () => true;
  map.setPlaces(placeFeatures(pred, dim));
  map.setAllTraces(view === "carnet" ? [] : traceFeatures(traces));
  map.setDoneTraces(view === "carnet" ? doneTraceFeatures() : []);
}

// ---------- Survol ----------
function hover(h) {
  const c = $("#hovercard");
  if (!h) { c.hidden = true; $$(".item.hl").forEach(e => e.classList.remove("hl")); return; }
  const x = BY[h.id]; if (!x) return;
  let sub;
  if (h.kind === "trace") { const t = x.traces.find(t => t.slug === h.slug) || x.traces[0]; sub = `${km(t.km)} · ${nf0.format(t.up)} m D+ · ${esc(x.kind === "rando" ? "Rando" : "Balade de " + x.name)}`; }
  else sub = `${mins(x.min)} de Caen · ${TH[x.t]}${isDone(x.id) ? " · fait" : ""}`;
  c.innerHTML = `<b>${esc(h.kind === "trace" ? (x.traces.find(t => t.slug === h.slug) || x.traces[0]).title : x.name)}</b><span>${sub}</span>`;
  c.style.left = h.point.x + "px"; c.style.top = h.point.y + "px"; c.hidden = false;
  $$(".item.hl").forEach(e => e.classList.remove("hl")); $(`.item[data-id="${x.id}"]`)?.classList.add("hl");
}

// ---------- Rendu commun ----------
const thumb = (x, cls = "thumb") => `<span class="${cls}" style="--c:var(--c-${x.t})">${x.photo ? `<img src="${esc(x.photo.thumb)}" alt="" loading="lazy" decoding="async">` : `<span class="ph">${ico(x.kind === "rando" ? "i-mountain" : "i-pin")}</span>`}${isDone(x.id) ? `<span class="done">${ico("i-check")}</span>` : ""}</span>`;
function itemHTML(x, extra = "") {
  const t = x.traces[0];
  const meta = x.kind === "rando" && t
    ? `<span>${ico("i-route")}${km(t.km)}</span><span>${ico("i-mountain")}${nf0.format(t.up)} m</span><span>${ico("i-clock")}${mins(walkMin(t.km, t.up))}</span>`
    : `<span class="th" style="--c:var(--c-${x.t})">${TH[x.t]}</span><span>${ico("i-car")}${mins(x.min)}</span><span>${ico("i-clock")}${esc(x.durL)}</span>`;
  return `<li><a class="item" data-id="${x.id}" href="${route(x)}">${thumb(x)}<span><h3>${esc(x.name)}</h3><span class="where">${esc(x.place)}</span><span class="meta">${meta}</span>${extra}</span></a></li>`;
}
function bindListHover(list) {
  list.onmouseover = e => { const a = e.target.closest(".item"); if (a && a.dataset.id !== list._h) { list._h = a.dataset.id; map.select(a.dataset.id); } };
  list.onmouseleave = () => { list._h = null; map.select(current?.id || null); };
}

// ---------- Explorer ----------
function matchesExplorer(x) {
  if (filt.theme && x.t !== filt.theme) return false;
  if (filt.q) return filt.q.split(/\s+/).every(w => x.search.includes(w));
  return true;
}
function renderExplorer() {
  $("#ex-themes").innerHTML = [["", "Tout"], ...Object.entries(TH)].map(([k, l]) =>
    `<button type="button" class="chip" data-t="${k}" aria-pressed="${filt.theme === k}" style="--c:var(--c-${k || "guerre"})">${k ? '<span class="dot"></span>' : ""}${l}</button>`).join("");
  let list = ITEMS.filter(matchesExplorer);
  const s = filt.sort;
  list.sort((a, b) => s === "name" ? a.name.localeCompare(b.name, "fr") : s === "todo" ? (isDone(a.id) - isDone(b.id)) || (a.min - b.min) : (a.min - b.min));
  $("#ex-count").textContent = `${list.length} sortie${list.length > 1 ? "s" : ""}${filt.q || filt.theme ? " trouvée" + (list.length > 1 ? "s" : "") : ""}`;
  $("#ex-list").innerHTML = list.map(x => itemHTML(x)).join("") || `<li class="empty">Rien ne correspond. Essaie un autre mot ou un autre thème.</li>`;
  $("#ex-sort").value = s;
}
$("#ex-themes").onclick = e => { const b = e.target.closest(".chip"); if (!b) return; filt.theme = b.dataset.t; renderExplorer(); syncMap(); fitVisible(); };
$("#q").addEventListener("input", debounce(e => { filt.q = norm(e.target.value.trim()); renderExplorer(); syncMap(); }, 120));
$("#ex-sort").onchange = e => { filt.sort = e.target.value; store.set("escapades.sort", filt.sort); renderExplorer(); };
function fitVisible() { const f = map.places.features; if (f.length && f.length < ITEMS.length) map.fitAll(f); }

// ---------- Randos ----------
const rScope = () => $("input[name=rscope]:checked").value;
function randoList() {
  const kmF = $("#r-km").value, lv = $("#r-lvl").value, ty = $("#r-type").value, loop = $("#r-loop").checked;
  return ITEMS.filter(x => x.traces.length && (rScope() === "all" || x.kind === "rando")).filter(x => {
    const t = x.traces[0];
    if (kmF && !(kmF === "s" ? t.km < 6 : kmF === "m" ? t.km >= 6 && t.km <= 12 : t.km > 12)) return false;
    if (lv && effort(t.km, t.up) !== +lv) return false;
    if (ty && x.milieu !== ty) return false;
    if (loop && !t.loop) return false;
    return true;
  }).sort((a, b) => a.min - b.min);
}
function renderRandos() {
  const list = randoList();
  $("#r-count").textContent = `${list.length} itinéraire${list.length > 1 ? "s" : ""} · ${km(list.reduce((s, x) => s + x.traces[0].km, 0))} de sentiers`;
  $("#r-list").innerHTML = list.map(x => {
    const t = x.traces[0];
    const extra = `<span class="meta">${x.kind === "lieu" ? `<span>${ico("i-route")}${km(t.km)}</span><span>${ico("i-mountain")}${nf0.format(t.up)} m</span>` : ""}<span>${ico("i-car")}${mins(x.min)}</span><span>${EFFORT[effort(t.km, t.up)]}</span>${t.loop ? `<span>${ico("i-loop")}Boucle</span>` : ""}</span>${sparkline(t.profile)}`;
    return itemHTML(x, extra);
  }).join("") || `<li class="empty">Aucun itinéraire avec ces filtres.</li>`;
}
["#r-km", "#r-lvl", "#r-type", "#r-loop"].forEach(s => $(s).addEventListener("change", () => { renderRandos(); syncMap(); }));
$("#r-scope").addEventListener("change", () => { renderRandos(); syncMap(); });

// ---------- Météo (Open-Meteo, sans clé) ----------
let WX = null;
const wxKind = c => c <= 1 ? ["sun", "w-sun", "Soleil"] : c === 2 ? ["sun", "w-partly", "Éclaircies"] : c === 3 ? ["cloud", "w-cloud", "Couvert"] : c <= 48 ? ["fog", "w-fog", "Brouillard"] : c <= 67 || (c >= 80 && c <= 82) ? ["rain", "w-rain", "Pluie"] : c <= 77 || c <= 86 ? ["cloud", "w-snow", "Neige"] : ["storm", "w-storm", "Orages"];
async function forecast(lat, lon) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&timezone=Europe%2FParis&forecast_days=10`;
  const r = await fetch(u); if (!r.ok) throw new Error("météo"); const j = await r.json();
  return j.daily.time.map((d, i) => ({ d, code: j.daily.weather_code[i], tmax: j.daily.temperature_2m_max[i], tmin: j.daily.temperature_2m_min[i], rain: j.daily.precipitation_probability_max[i], wind: j.daily.wind_speed_10m_max[i] }));
}
function wxCategory(day) { if (!day) return ""; const k = wxKind(day.code)[0]; if (day.wind >= 45) return "vent"; if (k === "rain" || k === "storm" || day.rain >= 60) return "pluie"; if (k === "sun") return "beau"; return "gris"; }
async function loadWeather() {
  try {
    const days = await forecast(49.18, -0.37);
    const wk = days.filter(d => [0, 6].includes(parseYmd(d.d).getDay())).slice(0, 2);
    WX = wk;
    const label = d => { const t = today(); return d.d === t ? "Aujourd'hui" : parseYmd(d.d).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" }).replace(/^./, c => c.toUpperCase()); };
    $("#wx").innerHTML = wk.map(d => { const [k, i, l] = wxKind(d.code); return `<div class="wday ${k}"><small>${label(d)} à Caen</small><b>${Math.round(d.tmax)}°</b>${ico(i)}<span>${l}${d.rain != null ? " · pluie " + d.rain + " %" : ""}</span><span>${ico("w-wind", "")} ${Math.round(d.wind)} km/h</span></div>`; }).join("")
      + `<p class="wx-note" id="wx-note"></p>`;
    const cat = wxCategory(wk[0]);
    if (cat && !$("#d-wx").dataset.touched) { $(`#d-wx input[value="${cat}"]`).checked = true; $("#wx-note").innerHTML = `Filtre météo réglé sur « ${$(`#d-wx input[value="${cat}"]`).nextElementSibling.textContent.toLowerCase()} » d'après la prévision du ${label(wk[0]).toLowerCase()}. <button type="button" id="wx-reset">Ignorer</button>`; updatePool(); }
  } catch (e) { $("#wx").innerHTML = `<div class="wx-load">Météo indisponible hors connexion. Choisis le temps prévu ci-dessous.</div>`; }
}
$("#wx").addEventListener("click", e => { if (e.target.id === "wx-reset") { $("#d-wx input[value='']").checked = true; $("#d-wx").dataset.touched = 1; $("#wx-note").textContent = ""; updatePool(); } });

// ---------- Surprends-moi ----------
$("#d-themes").innerHTML = Object.entries(TH).map(([k, l]) => `<button type="button" class="chip" data-t="${k}" aria-pressed="false" style="--c:var(--c-${k})"><span class="dot"></span>${l}</button>`).join("");
$("#d-themes").onclick = e => { const b = e.target.closest(".chip"); if (!b) return; b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); updatePool(); };
const dVal = n => $(`#draw input[name=${n}]:checked`).value;
function drawPool() {
  const dur = dVal("dur"), wx = dVal("wx"), max = +$("#d-drive").value, nw = $("#d-new").checked, wk = $("#d-walk").checked;
  const th = $$("#d-themes .chip[aria-pressed=true]").map(b => b.dataset.t);
  const season = WX?.[0] ? seasonOf(parseYmd(WX[0].d)) : seasonOf();
  return ITEMS.filter(x => {
    if (th.length && !th.includes(x.t) && !(th.includes("nature") && x.rando)) return false;
    if (nw && isDone(x.id)) return false;
    if (x.min != null && max < 85 && x.min > max) return false;
    if (wk && !x.traces.length) return false;
    const walkH = wk && x.kind !== "rando" && x.traces[0] ? walkMin(x.traces[0].km, x.traces[0].up) / 60 : 0;
    const h = x.dur + walkH;
    if (dur === "court" && h > 2.2) return false;
    if (dur === "demi" && (h < 1.4 || h > 4.6)) return false;
    if (dur === "journee" && h < 3) return false;
    if (wx === "pluie" && x.wx === "air") return false;
    if (wx === "vent" && (x.t === "cote" || x.milieu === "littoral") && x.wx !== "abri") return false;
    if (wx === "beau" && x.wx === "abri" && x.t !== "terroir") return false;
    if (season === "hiver" && x.cw) return false;
    return true;
  });
}
function updatePool() {
  $("#d-drive-o").textContent = +$("#d-drive").value >= 85 ? "Sans limite" : mins(+$("#d-drive").value);
  const n = drawPool().length; $("#d-pool").textContent = n ? `${n} escapade${n > 1 ? "s" : ""} possible${n > 1 ? "s" : ""}` : "Aucune escapade avec ces critères : desserre un peu les filtres.";
  $("#d-go").disabled = !n; if (view === "surprise") syncMap();
}
$("#draw").addEventListener("change", e => { if (e.target.name === "wx") $("#d-wx").dataset.touched = 1; updatePool(); });
$("#d-drive").addEventListener("input", updatePool);
let lastPick = null, rolling = false;
$("#d-go").onclick = async () => {
  if (rolling) return; const pool = drawPool(); if (!pool.length) return;
  const season = WX?.[0] ? seasonOf(parseYmd(WX[0].d)) : seasonOf();
  const w = pool.map(x => (x.seasons || ALLS).includes(season) ? 3 : 1);
  let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0; for (; i < pool.length - 1; i++) { r -= w[i]; if (r <= 0) break; }
  let x = pool[i]; if (pool.length > 1 && x.id === lastPick) x = pool[(i + 1) % pool.length];
  lastPick = x.id; rolling = true; $("#d-go").classList.add("rolling");
  const box = $("#d-result"); const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce && pool.length > 2) {
    box.innerHTML = `<div class="shuffle"><span id="shuf"></span></div>`;
    for (let k = 0; k < 14; k++) { const y = pool[Math.floor(Math.random() * pool.length)]; $("#shuf").innerHTML = `${esc(y.name)}<small>${esc(y.place)}</small>`; await new Promise(r => setTimeout(r, 40 + k * k * 1.6)); }
  }
  rolling = false; $("#d-go").classList.remove("rolling");
  showResult(x);
};
function heroHTML(x, h = "h2") {
  const p = x.photo;
  return `<div class="hero" style="--c:var(--c-${x.t})">${p ? `<img src="${esc(p.img)}" alt="${esc(x.name)}" decoding="async">` : `<span class="noimg">${ico(x.kind === "rando" ? "i-mountain" : "i-pin")}</span>`}
    ${p ? `<a class="credit" href="${esc(p.page)}" target="_blank" rel="noopener" title="${esc(p.artist + ", " + p.license)}">Photo ${esc(p.artist || "Wikimedia Commons")}, ${esc(p.license)}</a>` : ""}
    <div class="cap"><small><span class="th">${TH[x.t]}</span>${esc(x.place)}</small><${h}>${esc(x.name)}</${h}></div></div>`;
}
function showResult(x) {
  const wk = $("#d-walk").checked || x.kind === "rando"; const t = wk ? x.traces[0] : null;
  const day = WX?.[0] ? parseYmd(WX[0].d) : new Date(); const sun = sunTimes(day, x.lat, x.lon);
  const total = (x.min || 0) * 2 + (x.kind === "rando" ? 0 : x.dur * 60) + (t ? walkMin(t.km, t.up) : 0);
  $("#d-result").innerHTML = `<article class="result">${heroHTML(x)}<div class="body">
    <p class="why">${esc(x.why)}</p>
    <ol class="plan">
      <li><b>Route</b>${mins(x.min)} depuis Caen</li>
      ${x.kind === "rando" ? "" : `<li><b>Sur place</b>${esc(x.durL)}</li>`}
      ${t ? `<li><b>${x.kind === "rando" ? "Randonnée" : "Balade"}</b>${esc(t.title)} · ${km(t.km)}, ${nf0.format(t.up)} m D+, environ ${mins(walkMin(t.km, t.up))}</li>` : ""}
      <li><b>Au total</b>environ ${mins(Math.round(total / 15) * 15)} avec le retour${sun ? ` · coucher du soleil ${hm(sun.set)}` : ""}</li>
    </ol>
    ${x.warn ? `<div class="note">${ico("i-alert")}<span>${esc(x.warn)}</span></div>` : ""}
    <div class="btnrow"><a class="btn" href="${route(x)}">Voir la fiche</a><button type="button" class="btn ghost" id="d-again">${ico("i-dice")}Une autre</button><a class="btn ghost" href="${gmaps(x)}" target="_blank" rel="noopener">${ico("i-car")}Y aller</a></div>
  </div></article>`;
  $("#d-again").onclick = () => $("#d-go").click();
  map.select(x.id); if (t) map.showTrace(t.lines, true); else { map.showTrace(null); map.flyTo(x.ll, 11); }
  const vw = $(".views"), r = $("#d-result"); vw.scrollTo({ top: vw.scrollTop + r.getBoundingClientRect().top - vw.getBoundingClientRect().top - 12, behavior: "smooth" });
}
const gmaps = x => `https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lon}&travelmode=driving`;

// ---------- Fiches ----------
function variantHTML(t, i, sel, x) {
  const [kl, kc] = KIND[t.kind];
  return `<button type="button" class="variant" data-i="${i}" aria-pressed="${sel}"><b>${esc(t.title)}</b><span class="k">${km(t.km)}</span>
   <span class="meta"><span class="badge ${kc}">${kl}</span><span>${ico("i-mountain")}${nf0.format(t.up)} m D+</span><span>${ico("i-clock")}${mins(walkMin(t.km, t.up))}</span><span>${EFFORT[effort(t.km, t.up)]}</span>${t.loop ? `<span>${ico("i-loop")}Boucle</span>` : ""}${x.kind === "lieu" && t.near >= 500 ? `<span>${ico("i-pin")}à ${nf1.format(t.near / 1000)} km du site</span>` : ""}</span></button>`;
}
function traceBlock(x) {
  if (!x.traces.length) {
    if (!x.walk) return "";
    return `<section class="block"><h3>Balade aux alentours</h3><p class="info">${esc(x.walk.n)}. ${esc(x.walk.d)}</p>${x.walk.src ? `<p class="links"><a href="${esc(x.walk.src)}" target="_blank" rel="noopener">Voir l'itinéraire ${ico("i-ext")}</a></p>` : ""}</section>`;
  }
  return `<section class="block" id="trace-block"><h3>${x.kind === "rando" ? "Le tracé" : "Balade aux alentours"}<small>${x.traces.length > 1 ? x.traces.length + " variantes" : ""}</small></h3>
    <div class="variants" id="variants">${x.traces.map((t, i) => variantHTML(t, i, i === 0, x)).join("")}</div>
    <div class="profile" id="profile" style="margin-top:12px"></div>
    <p class="checked" id="trace-note"></p>
    <div class="btnrow" style="margin-top:10px"><button type="button" class="btn sm" id="gpx">${ico("i-download")}GPX</button><a class="btn ghost sm" id="trace-src" target="_blank" rel="noopener">${ico("i-ext")}Source</a><button type="button" class="btn ghost sm" id="trace-fit">${ico("i-route")}Voir le tracé</button></div>
  </section>`;
}
const KNOTE = { officiel: "Tracé GPX publié par l'office de tourisme sur Normandie Tourisme. Altitudes recalculées sur le relief IGN (RGE ALTI).", osm: "Sentier balisé tel qu'il est décrit dans OpenStreetMap. Altitudes recalculées sur le relief IGN (RGE ALTI).", propose: "Pas de sentier balisé trouvé ici : boucle calculée par Escapades sur les chemins OpenStreetMap. Elle n'est pas balisée, vérifie sur place." };

function selectTrace(x, i, fit = true) {
  const t = x.traces[i]; if (!t) return; curTrace = t;
  $$("#variants .variant").forEach(b => b.setAttribute("aria-pressed", +b.dataset.i === i));
  prof?.destroy();
  prof = drawProfile($("#profile"), t.profile, { onMove: d => map.posMarker(pointAt(t.lines, d)), onLeave: () => map.posMarker(null) });
  $("#trace-note").textContent = KNOTE[t.kind];
  const src = $("#trace-src"); if (t.src) { src.href = t.src; src.hidden = false; } else src.hidden = true;
  if (x.kind === "lieu") { const lines = t.lines; map.showTrace(lines, false); fitWith(lines, x.ll); } else map.showTrace(t.lines, fit);
}
function fitWith(lines, ll) {
  if (!map.map) return;
  const b = new maplibregl.LngLatBounds(); lines.forEach(l => l.forEach(p => b.extend(p))); if (ll) b.extend(ll);
  map.map.fitBounds(b, { padding: map.pad(80), maxZoom: 15, duration: 900 });
}

function logHTML(x) {
  const e = LOG[x.id] || {}; const on = !!e.done;
  return `<section class="block"><h3>Mon carnet</h3><div class="logbox ${on ? "on" : ""}" id="logbox">
    <button type="button" class="donebtn" id="lg-done" aria-pressed="${on}">${ico("i-check")}${on ? "Fait" : x.kind === "rando" ? "J'ai fait cette rando" : "J'y suis allé"}</button>
    ${on ? `<div class="row2"><label class="field"><span>Date</span><input type="date" id="lg-date" value="${esc(e.date || today())}"></label>
      <div class="field"><span>Note</span><div class="stars" id="lg-stars">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-n="${n}" class="${(e.rating || 0) >= n ? "on" : ""}" aria-label="${n} sur 5"><svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg></button>`).join("")}</div></div></div>
      ${x.kind === "lieu" && x.traces.length ? `<label class="switch"><input type="checkbox" id="lg-walk" ${e.walk ? "checked" : ""}><span></span>J'ai aussi fait la balade</label>` : ""}
      <label class="field"><span>Souvenirs</span><textarea id="lg-note" placeholder="Ce qui t'a plu, où vous avez mangé, à refaire en été…">${esc(e.note || "")}</textarea></label>
      <button type="button" class="btn ghost sm danger" id="lg-del" style="align-self:flex-start">${ico("i-trash")}Retirer du carnet</button>` : ""}
  </div></section>`;
}
function bindLog(x) {
  const upd = (patch, msg) => { LOG[x.id] = { ...(LOG[x.id] || {}), ...patch }; saveLog(); if (msg) toast(msg); };
  $("#lg-done").onclick = () => {
    if (isDone(x.id)) return;
    upd({ done: true, date: LOG[x.id]?.date || today(), trace: curTrace?.slug, walk: x.kind === "rando" ? true : LOG[x.id]?.walk }, "Ajouté à ton carnet");
    $("#log-wrap").innerHTML = logHTML(x); bindLog(x);
  };
  $("#lg-date")?.addEventListener("change", e => upd({ date: e.target.value }));
  $("#lg-walk")?.addEventListener("change", e => upd({ walk: e.target.checked, trace: curTrace?.slug }, e.target.checked ? "Balade ajoutée au carnet" : ""));
  $("#lg-note")?.addEventListener("input", debounce(e => upd({ note: e.target.value.slice(0, 4000) }), 400));
  $("#lg-stars")?.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const n = +b.dataset.n; const v = LOG[x.id].rating === n ? 0 : n; upd({ rating: v }); $$("#lg-stars button").forEach(s => s.classList.toggle("on", +s.dataset.n <= v)); });
  $("#lg-del")?.addEventListener("click", () => {
    const prev = LOG[x.id]; delete LOG[x.id]; saveLog(); $("#log-wrap").innerHTML = logHTML(x); bindLog(x);
    toast("Retiré du carnet", "Annuler", () => { LOG[x.id] = prev; saveLog(); $("#log-wrap").innerHTML = logHTML(x); bindLog(x); });
  });
}

function renderDetail(x) {
  current = x; curTrace = null;
  const t = x.traces[0], season = (x.seasons || ALLS);
  const facts = x.kind === "rando" && t
    ? [[km(t.km), "distance"], [nf0.format(t.up) + " m", "dénivelé positif"], [mins(walkMin(t.km, t.up)), "de marche"], [EFFORT[effort(t.km, t.up)], t.loop ? "boucle" : "aller simple"], [nf0.format(t.zmax) + " m", "point haut"], [mins(x.min), "de route"]]
    : [[mins(x.min), "de route"], [esc(x.durL), "sur place"], [season.length === 4 ? "Toute l'année" : season.map(s => SEASON_L[s]).join(", "), x.cw ? "fermé l'hiver" : "saison idéale"]];
  const srcs = (x.src || []).filter(u => /^https:\/\//.test(u));
  const st = ST[x.st] || ST.check;
  $("#v-detail").innerHTML = `<div class="dtop"><button type="button" id="d-back" aria-label="Retour">${ico("i-back")}</button><button type="button" id="d-share" aria-label="Partager">${ico("i-share")}</button></div>
   ${heroHTML(x, "h1")}
   <div class="dbody">
    <div class="facts">${facts.map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join("")}</div>
    <p class="why">${esc(x.why)}</p>
    ${x.story ? `<div class="story">${ico("i-scroll")}<b>${x.t === "legendes" ? "La légende" : "L'histoire"}</b>${esc(x.story)}</div>` : ""}
    ${x.warn ? `<div class="note">${ico("i-alert")}<span>${esc(x.warn)}</span></div>` : ""}
    ${x.tide ? `<div class="note">${ico("i-tide")}<span>Sortie liée à la marée : consulte l'horaire et le coefficient avant de partir.</span></div>` : ""}
    ${traceBlock(x)}
    ${x.kind === "lieu" ? `<section class="block"><h3>Infos pratiques <span class="statusline st-${x.st}">${ico(st[1])}${st[0]}</span></h3><p class="info">${esc(x.info || "")}</p><span class="checked">Tarifs et horaires recherchés en décembre 2026 : à confirmer avant de partir.</span></section>`
      : `<section class="block"><h3>À savoir <span class="statusline st-${x.st}">${ico(st[1])}${st[0]}</span></h3><p class="info">D'après la source : ${esc(x.km)}, niveau ${esc(x.lvl || "non précisé")}. Accès libre et gratuit.${x.info ? " " + esc(x.info) : ""}</p></section>`}
    <section class="block"><h3>Météo sur place</h3><div class="wx" id="site-wx"><div class="wx-load">Chargement…</div></div></section>
    <div id="log-wrap">${logHTML(x)}</div>
    <section class="block"><h3>Y aller</h3><div class="btnrow"><a class="btn" href="${gmaps(x)}" target="_blank" rel="noopener">${ico("i-car")}Itinéraire</a></div>
     <p class="checked">Trajet depuis l'hôtel de ville de Caen : ${mins(x.min)} (${x.gm ? "Google Maps, décembre 2026" : "calcul OSRM, à 5 min près"}).</p>
     ${srcs.length ? `<p class="links" style="margin-top:12px">${srcs.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname.replace(/^www\./, ""))}${ico("i-ext")}</a>`).join("")}</p>` : ""}</section>
   </div>`;
  $("#d-back").onclick = () => { location.hash = "#" + lastList; };
  $("#d-share").onclick = async () => { const u = location.href; try { if (navigator.share) await navigator.share({ title: x.name, url: u }); else { await navigator.clipboard.writeText(u); toast("Lien copié"); } } catch (e) { } };
  bindLog(x);
  map.select(x.id);
  if (x.traces.length) {
    $("#variants").onclick = e => { const b = e.target.closest(".variant"); if (b) selectTrace(x, +b.dataset.i); };
    $("#gpx").onclick = () => download(`${curTrace.slug}.gpx`, gpx(curTrace), "application/gpx+xml");
    $("#trace-fit").onclick = () => { map.showTrace(curTrace.lines, true); sheet("low"); };
    const pre = LOG[x.id]?.trace ? Math.max(0, x.traces.findIndex(t => t.slug === LOG[x.id].trace)) : 0;
    selectTrace(x, pre);
  } else { map.showTrace(null); map.flyTo(x.ll, 12.5); }
  $(".views").scrollTop = 0;
  siteWeather(x);
}
async function siteWeather(x) {
  try {
    const days = (await forecast(x.lat.toFixed(3), x.lon.toFixed(3))).slice(0, 4);
    if (current !== x) return;
    const box = $("#site-wx"); box.style.gridTemplateColumns = "repeat(4,minmax(0,1fr))";
    box.innerHTML = days.map(d => { const [k, i, l] = wxKind(d.code); return `<div class="wday ${k}" style="padding:10px;grid-template-columns:1fr" title="${l}"><small>${parseYmd(d.d).toLocaleDateString("fr-FR", { weekday: "short" })}</small>${ico(i)}<b style="font-size:20px">${Math.round(d.tmax)}°</b><span>${d.rain ?? 0} %</span></div>`; }).join("");
    box.querySelectorAll("svg").forEach(s => { s.style.gridRow = "auto"; s.style.gridColumn = "auto"; s.style.width = s.style.height = "28px"; });
  } catch (e) { const b = $("#site-wx"); if (b) b.innerHTML = `<div class="wx-load">Météo indisponible.</div>`; }
}
function gpx(t) {
  const segs = t.lines.map(l => `<trkseg>${l.map(p => `<trkpt lat="${p[1]}" lon="${p[0]}"/>`).join("")}</trkseg>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Escapades" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${esc(t.title)}</name><link href="${esc(t.src || "")}"/></metadata><trk><name>${esc(t.title)}</name>${segs}</trk></gpx>`;
}

// ---------- Carnet ----------
function renderCarnet() {
  const done = ITEMS.filter(x => isDone(x.id));
  const nS = S.filter(x => isDone(x.id)).length, nR = R.filter(x => isDone(x.id)).length;
  let kmT = 0, upT = 0;
  for (const x of done) if (x.traces.length && (x.kind === "rando" || LOG[x.id].walk)) { const t = x.traces.find(t => t.slug === LOG[x.id].trace) || x.traces[0]; kmT += t.km; upT += t.up; }
  const pct = Math.round(done.length / ITEMS.length * 100);
  $("#k-lede").textContent = done.length ? `${done.length} sortie${done.length > 1 ? "s" : ""} sur ${ITEMS.length}. La carte se remplit à chaque visite.` : "Coche une sortie dans sa fiche : elle s'allume ici et sur la carte.";
  $("#k-stats").innerHTML = `<div class="kstat hero1"><b>${pct}<small> %</small></b><span>de la carte explorée</span><div class="kbar"><i style="width:${pct}%"></i></div></div>
    <div class="kstat"><b>${nS}<small> / ${S.length}</small></b><span>lieux visités</span></div>
    <div class="kstat"><b>${nR}<small> / ${R.length}</small></b><span>randos nature</span></div>
    <div class="kstat"><b>${nf1.format(kmT)}<small> km</small></b><span>marchés · ${nf0.format(upT)} m D+</span></div>`;
  $("#k-themes").innerHTML = Object.entries(TH).map(([t, l]) => { const all = ITEMS.filter(x => x.t === t), d = all.filter(x => isDone(x.id)).length; return `<div class="krow" style="--c:var(--c-${t})"><span>${l}</span><span class="tr"><i style="width:${all.length ? d / all.length * 100 : 0}%"></i></span><em>${d}/${all.length}</em></div>`; }).join("");
  const ent = done.sort((a, b) => (LOG[b.id].date || "").localeCompare(LOG[a.id].date || ""));
  $("#k-log").innerHTML = ent.length ? ent.map(x => { const e = LOG[x.id]; return `<li class="tl" style="--c:var(--c-${x.t})" data-id="${x.id}"><time>${e.date ? fmtDate(e.date) : "Date inconnue"}${e.rating ? " · " + "★".repeat(e.rating) : ""}</time><a class="card" href="${route(x)}" style="text-decoration:none">${thumb(x)}<span><h3>${esc(x.name)}</h3>${e.note ? `<p>${esc(e.note)}</p>` : `<p>${esc(x.place)}${e.walk && x.kind === "lieu" ? " · balade faite" : ""}</p>`}</span></a></li>`; }).join("")
    : `<li class="kempty" style="list-style:none;margin-left:-16px"><b>Ton carnet est vierge</b>Tire une escapade, vas-y, puis ouvre sa fiche et appuie sur « J'y suis allé ». Date, note et souvenirs se rangent ici.</li>`;
  $("#k-log").style.borderLeft = ent.length ? "" : "0";
  const n = done.length; const tc = $("#tab-count"); tc.hidden = !n; tc.textContent = n;
}
function exportJSON() { return JSON.stringify({ app: "escapades", version: 2, exported: today(), entries: LOG }, null, 1); }
$("#k-export").onclick = () => { download(`escapades-carnet-${today()}.json`, exportJSON()); toast("Carnet téléchargé"); };
$("#k-copy").onclick = async () => { try { await navigator.clipboard.writeText(exportJSON()); toast("Carnet copié"); } catch (e) { $("#k-paste").value = exportJSON(); $("#k-paste").select(); toast("Copie refusée : le texte est sélectionné ci-dessous"); } };
function parseImport(txt) {
  let o; try { o = JSON.parse(txt); } catch (e) { throw new Error("Ce texte n'est pas un carnet valide (JSON illisible)."); }
  const ent = o && o.entries && typeof o.entries === "object" ? o.entries : o;
  if (!ent || typeof ent !== "object" || Array.isArray(ent)) throw new Error("Format non reconnu.");
  const clean = {};
  for (const [id, e] of Object.entries(ent)) {
    if (!BY[id] || !e || typeof e !== "object") continue;
    clean[id] = { done: !!e.done, date: typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : "", note: typeof e.note === "string" ? e.note.slice(0, 4000) : "",
      walk: !!e.walk, rating: Math.max(0, Math.min(5, +e.rating || 0)), trace: typeof e.trace === "string" ? e.trace : undefined };
  }
  if (!Object.keys(clean).length) throw new Error("Aucune sortie reconnue dans ce carnet.");
  return clean;
}
async function doImport(txt, mode) {
  let c; try { c = parseImport(txt); } catch (e) { toast(e.message); return; }
  const n = Object.keys(c).length, ns = n > 1 ? `${n} sorties` : "1 sortie";
  if (!(await confirmBox(mode === "replace" ? `Remplacer tout ton carnet par ${n > 1 ? "ces " + ns : "cette sortie"} ?` : `Ajouter ${ns} à ton carnet ? Celles qui y sont déjà seront mises à jour.`))) return;
  const prev = LOG; LOG = mode === "replace" ? c : { ...LOG, ...c }; saveLog();
  toast(`${ns} importée${n > 1 ? "s" : ""}`, "Annuler", () => { LOG = prev; saveLog(); });
}
$("#k-merge").onclick = () => doImport($("#k-paste").value, "merge");
$("#k-replace").onclick = () => doImport($("#k-paste").value, "replace");
$("#k-file").onchange = async e => { const f = e.target.files[0]; if (!f) return; try { doImport(await f.text(), "merge"); } catch (err) { toast("Lecture du fichier impossible"); } e.target.value = ""; };

function refreshAfterLog() {
  renderCarnet();
  if (view === "explorer") renderExplorer(); if (view === "randos") renderRandos();
  syncMap(); updatePool();
}

// ---------- Fonds de carte ----------
function renderBasemaps() {
  $("#bm-grid").innerHTML = BASEMAPS.filter(b => !b.needsKey || map.opts.key).map(b => `<button type="button" class="bm" data-b="${b.id}" aria-pressed="${map.opts.basemap === b.id}"><i style="background-image:url('${map.thumbUrl(b)}');${b.id === "carte" ? "filter:saturate(.55) brightness(1.04)" : ""}${b.needsKey ? "background:var(--slate)" : ""}"></i>${b.label}</button>`).join("");
  $("#ov-relief").checked = map.opts.relief; $("#ov-contours").checked = map.opts.contours; $("#ov-traces").checked = map.opts.traces; $("#ign-key").value = map.opts.key || "";
}
$("#m-layers").onclick = () => { const p = $("#basemaps"), open = p.hidden; p.hidden = !open; $("#m-layers").setAttribute("aria-expanded", open); if (open) renderBasemaps(); };
$("#bm-grid").onclick = e => { const b = e.target.closest(".bm"); if (!b) return; map.setBasemap(b.dataset.b); renderBasemaps(); };
$("#ov-relief").onchange = e => map.setOverlay("relief", e.target.checked);
$("#ov-contours").onchange = e => map.setOverlay("contours", e.target.checked);
$("#ov-traces").onchange = e => map.setOverlay("traces", e.target.checked);
$("#ign-key").addEventListener("change", e => { map.opts.key = e.target.value.trim(); map.save(); renderBasemaps(); });
$("#m-in").onclick = () => map.map.zoomIn(); $("#m-out").onclick = () => map.map.zoomOut();
$("#m-locate").onclick = async () => { $("#m-locate").classList.add("active"); try { await map.locate(); } catch (e) { toast("Position indisponible (autorisation refusée ou pas de GPS)"); $("#m-locate").classList.remove("active"); } };
document.addEventListener("click", e => { if (!$("#basemaps").hidden && e.target.isConnected && !e.target.closest("#basemaps,#m-layers")) { $("#basemaps").hidden = true; $("#m-layers").setAttribute("aria-expanded", "false"); } });
$("#legend").innerHTML = Object.entries(TH).map(([k, l]) => `<span style="--c:var(--c-${k})"><i class="${k === "rando" ? "tri" : ""}"></i>${l}</span>`).join("");

// ---------- Feuille mobile ----------
const SNAP = { low: .24, mid: .52, high: .9 };
let sheetPos = "mid";
function sheet(pos) { if (innerWidth >= 900) return; sheetPos = pos; $("#panel").style.setProperty("--sheet", Math.round(SNAP[pos] * innerHeight) + "px"); document.documentElement.style.setProperty("--sheet", Math.round(SNAP[pos] * innerHeight) + "px"); }
(function dragSheet() {
  const g = $("#grab"), p = $("#panel"); let y0, h0;
  g.addEventListener("pointerdown", e => { y0 = e.clientY; h0 = p.getBoundingClientRect().height; p.classList.add("dragging"); g.setPointerCapture(e.pointerId); });
  g.addEventListener("pointermove", e => { if (y0 == null) return; const h = Math.max(110, Math.min(innerHeight * .94, h0 + (y0 - e.clientY))); p.style.setProperty("--sheet", h + "px"); });
  g.addEventListener("pointerup", e => { if (y0 == null) return; p.classList.remove("dragging"); const r = p.getBoundingClientRect().height / innerHeight; const moved = Math.abs(e.clientY - y0) > 6; y0 = null;
    if (!moved) { sheet(sheetPos === "high" ? "mid" : "high"); return; }
    sheet(Object.entries(SNAP).sort((a, b) => Math.abs(a[1] - r) - Math.abs(b[1] - r))[0][0]); });
})();

// ---------- Navigation ----------
let routed = false;
function routeTo() {
  const h = location.hash.slice(1) || "explorer";
  const m = h.match(/^(lieu|rando)-(.+)$/);
  const v = m ? "detail" : ["explorer", "surprise", "randos", "carnet"].includes(h) ? h : "explorer";
  if (v !== "detail") { lastList = v; current = null; prof?.destroy(); prof = null; map.showTrace?.(null); map.select(null); }
  if (v === "detail" && !routed) lastList = m[1] === "rando" ? "randos" : "explorer";
  routed = true; view = v;
  $$(".view").forEach(s => s.classList.toggle("on", s.id === "v-" + v));
  $$("#tabs a").forEach(a => { if (a.dataset.v === (v === "detail" ? lastList : v)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  if (v === "explorer") renderExplorer();
  if (v === "randos") renderRandos();
  if (v === "carnet") renderCarnet();
  if (v === "surprise") updatePool();
  if (v === "detail") { const x = BY[m[2]]; if (x) { renderDetail(x); document.title = x.name + " · Escapades"; } else location.hash = "#explorer"; }
  else document.title = "Escapades";
  if (v !== "detail") $(".views").scrollTop = 0;
  const prev = view0; view0 = v;
  syncMap();
  if (v !== "detail" && prev !== v && map.map) map.fitAll(map.places.features.length ? map.places.features : placeFeatures());
}
let view0 = null;
addEventListener("hashchange", routeTo);
addEventListener("keydown", e => {
  if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); if (view !== "explorer") location.hash = "#explorer"; setTimeout(() => $("#q").focus(), 30); }
  if (e.key === "Escape" && view === "detail" && !/input|textarea/i.test(document.activeElement.tagName)) location.hash = "#" + lastList;
});
bindListHover($("#ex-list")); bindListHover($("#r-list"));

// ---------- Démarrage ----------
$("#app").classList.remove("booting");
sheet("mid");
renderCarnet();
routeTo();
loadWeather();
await map.init();
view0 = null; routeTo();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => { });
