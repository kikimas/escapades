// Carte : fonds IGN (Géoplateforme), lieux, tracés et interactions
import { $, esc, store } from "./util.js";

const GEOPF = "https://data.geopf.fr";
const GLYPHS = GEOPF + "/annexes/ressources/vectorTiles/fonts/{fontstack}/{range}.pbf";
const wmts = (layer, fmt = "image/png", style = "normal", base = GEOPF + "/wmts", key = "") =>
  `${base}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${encodeURIComponent(fmt)}${key ? "&apikey=" + encodeURIComponent(key) : ""}`;
const ATTR_IGN = '<a href="https://www.ign.fr/" target="_blank" rel="noopener">© IGN Géoplateforme</a>';

export const BASEMAPS = [
  { id: "carte", label: "Carte", thumb: [GEOPF + "/wmts", "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2"] },
  { id: "topo", label: "Topo", thumb: [GEOPF + "/wmts", "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2"], relief: true },
  { id: "photo", label: "Photo", thumb: [GEOPF + "/wmts", "HR.ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg"] },
  { id: "1950", label: "1950", thumb: [GEOPF + "/wmts", "GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN50.1950", "image/jpeg"] },
  { id: "scan25", label: "SCAN 25", needsKey: true }
];

// ---------- Couleurs ----------
function parseColor(c) {
  if (typeof c !== "string") return null;
  c = c.trim();
  let m;
  if ((m = c.match(/^#([0-9a-f]{3,8})$/i))) {
    let h = m[1]; if (h.length <= 4) h = [...h].map(x => x + x).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  if ((m = c.match(/^rgba?\(([^)]+)\)$/i))) { const p = m[1].split(",").map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  if ((m = c.match(/^hsla?\(([^)]+)\)$/i))) {
    const p = m[1].split(",").map(s => parseFloat(s)); const [r, g, b] = hsl2rgb(p[0] / 360, p[1] / 100, p[2] / 100); return [r, g, b, p[3] ?? 1];
  }
  return null;
}
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255];
  const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}
const out = (r, g, b, a) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`;
// Teinte maison : fonds doux et chauds le jour, ardoise la nuit
function recolor(c, dark, kind) {
  const p = parseColor(c); if (!p) return c;
  let [h, s, l] = rgb2hsl(p[0], p[1], p[2]);
  if (!dark) {
    if (kind === "text") { s *= .55; l = Math.min(l, .42); }
    else { s *= .62; l = .1 + l * .9; }
  } else {
    if (kind === "text") { s *= .35; l = Math.max(.72, 1 - l * .7); }
    else if (kind === "halo") { h = .55; s = .2; l = .08; }
    else {
      const isWater = h > .5 && h < .65 && s > .15;
      s *= isWater ? .5 : .32; l = isWater ? .13 : .09 + (1 - l) * .25 + (l > .9 ? 0.02 : 0);
      if (!isWater) h = h * .4 + .55 * .6;
    }
  }
  const [r, g, b] = hsl2rgb(h, Math.min(1, s), Math.min(1, Math.max(0, l)));
  return out(r, g, b, p[3]);
}
function deepColor(v, dark, kind) {
  if (typeof v === "string") return recolor(v, dark, kind);
  if (Array.isArray(v)) return v.map(x => deepColor(x, dark, kind));
  if (v && typeof v === "object" && v.stops) return { ...v, stops: v.stops.map(([z, c]) => [z, deepColor(c, dark, kind)]) };
  return v;
}

let vectorStyleCache = null;
async function ignVectorStyle() {
  if (!vectorStyleCache) vectorStyleCache = fetch(GEOPF + "/annexes/ressources/vectorTiles/styles/PLAN.IGN/attenue.json").then(r => r.json());
  return JSON.parse(JSON.stringify(await vectorStyleCache));
}

async function buildStyle(id, dark, opts) {
  const reliefOn = opts.relief, contoursOn = opts.contours;
  let style;
  if (id === "carte") {
    style = await ignVectorStyle();
    for (const l of style.layers) {
      const p = l.paint || {};
      for (const k of Object.keys(p)) {
        if (/color$/.test(k)) p[k] = deepColor(p[k], dark, k === "text-color" ? "text" : k === "text-halo-color" ? "halo" : "fill");
      }
      // POI, pictos et bâtiments très détaillés : on allège pour laisser parler nos lieux
      if (/pictogramme|poi|toponyme - parcellaire|bati - indifferencie|ocs - batiment/i.test(l.id) && l.type === "symbol") l.layout = { ...(l.layout || {}), visibility: "none" };
    }
    style.glyphs = GLYPHS;
  } else {
    let src;
    if (id === "topo") src = { tiles: [wmts("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2")], maxzoom: 19 };
    if (id === "photo") src = { tiles: [wmts("HR.ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")], maxzoom: 19 };
    if (id === "1950") src = { tiles: [wmts("GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN50.1950", "image/jpeg", "SCAN50_1950")], maxzoom: 15 };
    if (id === "scan25") src = { tiles: [wmts("GEOGRAPHICALGRIDSYSTEMS.MAPS", "image/jpeg", "normal", GEOPF + "/private/wmts", opts.key)], maxzoom: 16 };
    style = { version: 8, glyphs: GLYPHS, sources: { base: { type: "raster", tileSize: 256, attribution: ATTR_IGN, ...src } },
      layers: [{ id: "bg", type: "background", paint: { "background-color": dark ? "#0f181d" : "#eef1ee" } },
        { id: "base", type: "raster", source: "base", paint: dark && id !== "photo" ? { "raster-brightness-max": .82, "raster-saturation": -.25, "raster-contrast": .05 } : {} }] };
  }
  // Relief et courbes, posés sous les libellés
  const firstSymbol = style.layers.find(l => l.type === "symbol")?.id;
  const insert = (layer) => { const i = firstSymbol ? style.layers.findIndex(l => l.id === firstSymbol) : style.layers.length; style.layers.splice(i, 0, layer); };
  style.sources["relief-lo"] = { type: "raster", tileSize: 256, maxzoom: 15, tiles: [wmts("ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW", "image/png", "estompage_grayscale")], attribution: ATTR_IGN };
  style.sources["relief-hi"] = { type: "raster", tileSize: 256, minzoom: 11, maxzoom: 18, tiles: [wmts("IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW")], attribution: ATTR_IGN };
  style.sources["contours"] = { type: "raster", tileSize: 256, minzoom: 6, maxzoom: 18, tiles: [wmts("ELEVATION.CONTOUR.LINE")], attribution: ATTR_IGN };
  const showRelief = reliefOn && id !== "photo" && id !== "1950";
  const rOp = id === "topo" ? (dark ? .5 : .38) : (dark ? .45 : .26);
  insert({ id: "relief-lo", type: "raster", source: "relief-lo", maxzoom: 12, layout: { visibility: showRelief ? "visible" : "none" }, paint: { "raster-opacity": rOp, "raster-fade-duration": 0, ...(dark ? { "raster-brightness-max": .5 } : {}) } });
  insert({ id: "relief-hi", type: "raster", source: "relief-hi", minzoom: 12, layout: { visibility: showRelief ? "visible" : "none" }, paint: { "raster-opacity": rOp, ...(dark ? { "raster-brightness-max": .5 } : {}) } });
  insert({ id: "contours", type: "raster", source: "contours", minzoom: 12, layout: { visibility: contoursOn ? "visible" : "none" }, paint: { "raster-opacity": dark ? .55 : .75 } });
  return style;
}

// ---------- Icônes de lieux (dessinées au canvas) ----------
function makeIcon(color, done, tri, size) {
  const pr = 2, S = size * pr, c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d"); g.scale(pr, pr); const m = size / 2;
  g.shadowColor = "rgba(0,0,0,.28)"; g.shadowBlur = 3; g.shadowOffsetY = 1;
  g.fillStyle = "#fff"; g.beginPath();
  if (tri) { g.moveTo(m, 2); g.lineTo(size - 2, size - 3.5); g.lineTo(2, size - 3.5); g.closePath(); }
  else g.arc(m, m, m - 2, 0, Math.PI * 2);
  g.fill(); g.shadowColor = "transparent";
  g.fillStyle = color; g.beginPath();
  if (tri) { g.moveTo(m, 6.2); g.lineTo(size - 6, size - 6); g.lineTo(6, size - 6); g.closePath(); }
  else g.arc(m, m, m - (done ? 4 : 4.6), 0, Math.PI * 2);
  g.fill();
  if (done) {
    g.strokeStyle = "#fff"; g.lineWidth = 2.4; g.lineCap = g.lineJoin = "round"; g.beginPath();
    const o = tri ? 2.5 : 0;
    g.moveTo(m - 4.6, m + o); g.lineTo(m - 1.4, m + 3.2 + o); g.lineTo(m + 4.8, m - 3.4 + o); g.stroke();
  } else if (!tri) { g.fillStyle = "rgba(255,255,255,.92)"; g.beginPath(); g.arc(m, m, 2.4, 0, Math.PI * 2); g.fill(); }
  return { width: S, height: S, data: g.getImageData(0, 0, S, S).data };
}
function arrowIcon(color) {
  const pr = 2, s = 14, c = document.createElement("canvas"); c.width = c.height = s * pr; const g = c.getContext("2d"); g.scale(pr, pr);
  g.strokeStyle = color; g.lineWidth = 2.4; g.lineCap = g.lineJoin = "round"; g.beginPath(); g.moveTo(4, 3); g.lineTo(10, 7); g.lineTo(4, 11); g.stroke();
  return { width: s * pr, height: s * pr, data: g.getImageData(0, 0, s * pr, s * pr).data };
}

// ---------- Contrôleur ----------
export class MapCtl {
  constructor(el, { colors, onPick, onTracePick, onHover }) {
    this.colors = colors; this.onPick = onPick; this.onTracePick = onTracePick; this.onHover = onHover;
    this.opts = { basemap: "carte", relief: true, contours: false, traces: true, key: "", ...store.get("escapades.map", {}) };
    if (this.opts.basemap === "scan25" && !this.opts.key) this.opts.basemap = "carte";
    this.dark = matchMedia("(prefers-color-scheme: dark)").matches;
    this.places = { type: "FeatureCollection", features: [] };
    this.allTraces = { type: "FeatureCollection", features: [] };
    this.sel = { type: "FeatureCollection", features: [] };
    this.done = { type: "FeatureCollection", features: [] };
    this.selectedId = null; this.dim = false;
    this.ready = new Promise(r => (this._ready = r));
    this.el = el;
  }
  async init() {
    const style = await buildStyle(this.opts.basemap, this.dark, this.opts);
    this.map = new maplibregl.Map({
      container: this.el, style, center: [-0.36, 49.14], zoom: 8.6, minZoom: 6, maxZoom: 18.5,
      attributionControl: { compact: true, customAttribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>' },
      dragRotate: false, pitchWithRotate: false, cooperativeGestures: false, fadeDuration: 150
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.on("style.load", () => { this.addOverlays(); ["relief", "contours", "traces"].forEach(k => this.setOverlay(k, this.opts[k])); });
    this.map.on("styleimagemissing", e => this.addImages(e.id));
    this.bindEvents();
    await new Promise(r => this.map.once("load", r));
    this._ready();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => { this.dark = e.matches; this.setBasemap(this.opts.basemap); });
  }
  save() { const { basemap, relief, contours, traces, key } = this.opts; store.set("escapades.map", { basemap, relief, contours, traces, key }); }
  addImages(only) {
    const m = this.map; const C = this.colors();
    for (const [t, col] of Object.entries(C.themes)) {
      for (const d of [0, 1]) {
        const id = `m-${t}${d ? "-d" : ""}`; if (only && only !== id) continue;
        if (!m.hasImage(id)) m.addImage(id, makeIcon(col, d, t === "rando", d ? 30 : 26), { pixelRatio: 2 });
      }
    }
    if ((!only || only === "arrow") && !m.hasImage("arrow")) m.addImage("arrow", arrowIcon("#ffffff"), { pixelRatio: 2 });
  }
  addOverlays() {
    const m = this.map, C = this.colors();
    this.addImages();
    const add = (id, data) => { if (!m.getSource(id)) m.addSource(id, { type: "geojson", data }); };
    add("all-traces", this.allTraces); add("done-traces", this.done); add("sel-trace", this.sel); add("places", this.places);
    const tc = C.rando, halo = this.dark ? "#0f181d" : "#ffffff";
    m.addLayer({ id: "all-traces", type: "line", source: "all-traces", minzoom: 8.5, layout: { "line-join": "round", "line-cap": "round", visibility: this.opts.traces ? "visible" : "none" },
      paint: { "line-color": tc, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.4, 14, 3.2], "line-opacity": ["case", ["boolean", ["feature-state", "hover"], false], .95, .5] } });
    m.addLayer({ id: "done-traces", type: "line", source: "done-traces", layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": C.done, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2, 14, 4.5], "line-opacity": .85 } });
    m.addLayer({ id: "sel-casing", type: "line", source: "sel-trace", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": halo, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 6.5, 13, 9, 16, 12.5] } });
    m.addLayer({ id: "sel-line", type: "line", source: "sel-trace", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": C.trace, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3.5, 13, 5, 16, 7.5] } });
    m.addLayer({ id: "sel-arrows", type: "symbol", source: "sel-trace", minzoom: 12.5, layout: { "symbol-placement": "line", "symbol-spacing": 110, "icon-image": "arrow", "icon-size": ["interpolate", ["linear"], ["zoom"], 12.5, .75, 16, 1.05], "icon-allow-overlap": true, "icon-rotation-alignment": "map" } });
    m.addLayer({ id: "places-halo", type: "circle", source: "places", filter: ["==", ["get", "id"], this.selectedId || ""],
      paint: { "circle-radius": 22, "circle-color": ["get", "color"], "circle-opacity": .22, "circle-stroke-width": 2, "circle-stroke-color": ["get", "color"] } });
    m.addLayer({ id: "places", type: "symbol", source: "places",
      layout: { "icon-image": ["concat", "m-", ["get", "t"], ["case", ["get", "done"], "-d", ""]], "icon-allow-overlap": true, "icon-ignore-placement": true,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 7, .78, 11, 1, 15, 1.15], "symbol-sort-key": ["case", ["get", "done"], 2, 1] },
      paint: { "icon-opacity": ["case", ["all", ["get", "dim"], ["!", ["get", "done"]]], .42, 1] } });
    m.addLayer({ id: "places-label", type: "symbol", source: "places", minzoom: 10.2,
      layout: { "text-field": ["get", "name"], "text-font": ["Source Sans Pro Bold"], "text-size": 13.5, "text-offset": [0, 1.35], "text-anchor": "top", "text-max-width": 9, "text-optional": true },
      paint: { "text-color": this.dark ? "#e9efee" : "#14232b", "text-halo-color": halo, "text-halo-width": 1.6 } });
    this.applySelection();
  }
  bindEvents() {
    const m = this.map; let hoverTrace = null;
    m.on("mousemove", "places", e => { m.getCanvas().style.cursor = "pointer"; const f = e.features[0]; this.onHover?.({ kind: "place", id: f.properties.id, point: e.point }); });
    m.on("mouseleave", "places", () => { m.getCanvas().style.cursor = ""; this.onHover?.(null); });
    m.on("click", "places", e => { const f = e.features[0]; this.onPick?.(f.properties.id); });
    m.on("mousemove", "all-traces", e => {
      if (m.queryRenderedFeatures(e.point, { layers: ["places"] }).length) return;
      const f = e.features[0]; m.getCanvas().style.cursor = "pointer";
      if (hoverTrace !== f.id) { if (hoverTrace != null) m.setFeatureState({ source: "all-traces", id: hoverTrace }, { hover: false }); hoverTrace = f.id; m.setFeatureState({ source: "all-traces", id: hoverTrace }, { hover: true }); }
      this.onHover?.({ kind: "trace", id: f.properties.owner, slug: f.properties.slug, point: e.point });
    });
    m.on("mouseleave", "all-traces", () => { if (hoverTrace != null) m.setFeatureState({ source: "all-traces", id: hoverTrace }, { hover: false }); hoverTrace = null; m.getCanvas().style.cursor = ""; this.onHover?.(null); });
    m.on("click", "all-traces", e => { if (m.queryRenderedFeatures(e.point, { layers: ["places"] }).length) return; const f = e.features[0]; this.onTracePick?.(f.properties.owner, f.properties.slug); });
    m.on("movestart", () => this.onHover?.(null));
  }
  setPlaces(features) { this.places.features = features; this.map?.getSource("places")?.setData(this.places); }
  setAllTraces(features) { this.allTraces.features = features; this.map?.getSource("all-traces")?.setData(this.allTraces); }
  setDoneTraces(features) { this.done.features = features; this.map?.getSource("done-traces")?.setData(this.done); }
  showTrace(lines, fit = true, padding) {
    if (!this.map) return;
    this.sel.features = lines ? [{ type: "Feature", geometry: { type: "MultiLineString", coordinates: lines }, properties: {} }] : [];
    this.map.getSource("sel-trace")?.setData(this.sel);
    if (lines && fit) {
      const b = new maplibregl.LngLatBounds(); lines.forEach(l => l.forEach(p => b.extend(p)));
      this.map.fitBounds(b, { padding: padding || this.pad(60), maxZoom: 15.5, duration: 900 });
    }
    if (!lines) this.posMarker(null);
    this.startMarker?.remove(); this.startMarker = null;
    if (lines) {
      const el = document.createElement("div"); el.className = "start-pin"; el.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="10" fill="#fff"/><circle cx="12" cy="12" r="7.5" fill="#2d6a3e"/><path d="M10 8.5v7l5.5-3.5z" fill="#fff"/></svg>';
      el.title = "Départ"; this.startMarker = new maplibregl.Marker({ element: el }).setLngLat(lines[0][0]).addTo(this.map);
    }
  }
  posMarker(ll) {
    if (!this.map) return;
    if (!ll) { this._pos?.remove(); this._pos = null; return; }
    if (!this._pos) { const el = document.createElement("div"); el.className = "pos-dot"; this._pos = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(this.map); }
    else this._pos.setLngLat(ll);
  }
  select(id) { this.selectedId = id; this.applySelection(); }
  applySelection() { if (this.map?.getLayer("places-halo")) this.map.setFilter("places-halo", ["==", ["get", "id"], this.selectedId || ""]); }
  pad(base = 40) {
    const mobile = innerWidth < 900;
    if (!mobile) return { top: base, bottom: base, left: base, right: base + 50 };
    const sheet = $("#panel").getBoundingClientRect().height;
    return { top: base + 10, bottom: Math.min(sheet + 20, innerHeight * .7), left: 30, right: 60 };
  }
  flyTo(ll, zoom = 12.5) {
    if (!this.map) return; this.map.flyTo({ center: ll, zoom: Math.max(zoom, this.map.getZoom()), padding: this.pad(40), duration: 900, essential: true }); }
  fitAll(features) {
    if (!this.map) return;
    const b = new maplibregl.LngLatBounds(); features.forEach(f => b.extend(f.geometry.coordinates));
    if (!b.isEmpty()) this.map.fitBounds(b, { padding: this.pad(50), maxZoom: 12, duration: 700 });
  }
  async setBasemap(id) {
    this.opts.basemap = id; this.save();
    const style = await buildStyle(id, this.dark, this.opts);
    this.map.setStyle(style, { diff: false });
  }
  setOverlay(k, on) {
    this.opts[k] = on; this.save(); const m = this.map;
    if (k === "relief") ["relief-lo", "relief-hi"].forEach(l => m.getLayer(l) && m.setLayoutProperty(l, "visibility", on && !["photo", "1950"].includes(this.opts.basemap) ? "visible" : "none"));
    if (k === "contours" && m.getLayer("contours")) m.setLayoutProperty("contours", "visibility", on ? "visible" : "none");
    if (k === "traces" && m.getLayer("all-traces")) m.setLayoutProperty("all-traces", "visibility", on ? "visible" : "none");
  }
  thumbUrl(b) {
    if (!b.thumb) return "";
    const [base, layer, fmt = "image/png"] = b.thumb;
    const style = layer.includes("1950") ? "SCAN50_1950" : "normal";
    return wmts(layer, fmt, style, base).replace("{z}", 12).replace("{y}", 1403).replace("{x}", 2043);
  }
  locate() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error("Géolocalisation indisponible"));
      navigator.geolocation.getCurrentPosition(p => {
        const ll = [p.coords.longitude, p.coords.latitude];
        if (!this._me) { const el = document.createElement("div"); el.className = "me-dot"; this._me = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(this.map); }
        else this._me.setLngLat(ll);
        this.map.flyTo({ center: ll, zoom: Math.max(14, this.map.getZoom()), padding: this.pad(40) }); res(ll);
      }, e => rej(e), { enableHighAccuracy: true, timeout: 12000 });
    });
  }
}
