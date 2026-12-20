// Profil altimétrique interactif, synchronisé avec la carte
import { nf0, nf1 } from "./util.js";

// Position sur le tracé à une distance donnée (km), à partir des lignes simplifiées
export function pointAt(lines, distKm) {
  const R = 6371008.8, r = Math.PI / 180;
  const d = (a, b) => { const la1 = a[1] * r, la2 = b[1] * r, h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  let left = distKm * 1000;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const s = d(l[i - 1], l[i]);
    if (left <= s) { const t = s ? left / s : 0; return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]; }
    left -= s;
  }
  const last = lines[lines.length - 1]; return last[last.length - 1];
}
// Distance le long du tracé du point le plus proche d'une position (pour le survol carte vers profil)
export function distOf(lines, ll) {
  const R = 6371008.8, r = Math.PI / 180;
  const d = (a, b) => { const la1 = a[1] * r, la2 = b[1] * r, h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  let acc = 0, best = Infinity, at = 0;
  for (const l of lines) for (let i = 0; i < l.length; i++) { if (i) acc += d(l[i - 1], l[i]); const q = d(l[i], ll); if (q < best) { best = q; at = acc; } }
  return { km: at / 1000, off: best };
}

export function drawProfile(box, prof, { onMove, onLeave } = {}) {
  const tip = document.createElement("div"); tip.className = "tip";
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  box.replaceChildren(tip, svg);
  const maxD = prof[prof.length - 1][0];
  const zs = prof.map(p => p[1]); let zmin = Math.min(...zs), zmax = Math.max(...zs);
  const span = Math.max(40, zmax - zmin); zmin = Math.floor((zmin - span * .15) / 10) * 10; zmax = Math.ceil((zmax + span * .12) / 10) * 10;
  let W = 0, H = 150; const padL = 34, padB = 18, padT = 26;
  const X = d => padL + (d / maxD) * (W - padL - 4), Y = z => padT + (1 - (z - zmin) / (zmax - zmin)) * (H - padT - padB);
  const setTip = (d, z) => { tip.innerHTML = d == null ? `<span>Dénivelé</span> ${nf0.format(zmin)} à ${nf0.format(zmax)} m <span>· survole le profil</span>` : `${nf1.format(d)} km <span>·</span> ${nf0.format(z)} m`; };
  function draw() {
    W = svg.clientWidth || box.clientWidth - 28; if (!W) return;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const pts = prof.map(([d, z]) => `${X(d).toFixed(1)},${Y(z).toFixed(1)}`);
    const step = niceStep(zmax - zmin, 3), kstep = niceStep(maxD, 5);
    let grid = "";
    for (let z = Math.ceil(zmin / step) * step; z <= zmax; z += step) grid += `<line x1="${padL}" x2="${W}" y1="${Y(z)}" y2="${Y(z)}"/><text x="${padL - 6}" y="${Y(z) + 4}" text-anchor="end">${z}</text>`;
    for (let k = 0; k <= maxD + 1e-9; k += kstep) grid += `<text x="${X(k)}" y="${H - 3}" text-anchor="middle">${nf1.format(k)}${k === 0 ? "" : ""}</text>`;
    svg.innerHTML = `<g class="grid">${grid}<text x="${W}" y="${H - 3}" text-anchor="end">km</text></g>
      <path class="area" d="M${X(0)},${Y(zmin)} L${pts.join(" L")} L${X(maxD)},${Y(zmin)}Z"/>
      <path class="ln" d="M${pts.join(" L")}"/>
      <g class="cur" style="display:none"><line y1="${padT - 6}" y2="${H - padB}"/><circle r="5"/></g>`;
  }
  const ro = new ResizeObserver(draw); ro.observe(box); draw(); setTip();
  const zAt = d => { let i = prof.findIndex(p => p[0] >= d); if (i <= 0) return prof[Math.max(0, i)][1]; const a = prof[i - 1], b = prof[i]; return a[1] + (b[1] - a[1]) * ((d - a[0]) / (b[0] - a[0] || 1)); };
  function show(d) {
    const g = svg.querySelector(".cur"); if (!g) return;
    if (d == null) { g.style.display = "none"; setTip(); return; }
    const z = zAt(d); g.style.display = ""; g.querySelector("line").setAttribute("x1", X(d)); g.querySelector("line").setAttribute("x2", X(d));
    const c = g.querySelector("circle"); c.setAttribute("cx", X(d)); c.setAttribute("cy", Y(z)); setTip(d, z);
  }
  const move = e => {
    const r = svg.getBoundingClientRect(); const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    const d = Math.max(0, Math.min(maxD, ((x / r.width) * W - padL) / (W - padL - 4) * maxD)); show(d); onMove?.(d);
  };
  svg.addEventListener("pointermove", move); svg.addEventListener("touchmove", move, { passive: true });
  svg.addEventListener("pointerleave", () => { show(null); onLeave?.(); });
  return { show, destroy: () => ro.disconnect() };
}
function niceStep(range, target) {
  const raw = range / target, p = 10 ** Math.floor(Math.log10(raw)), n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}
// Petit profil pour les listes
export function sparkline(prof, w = 200, h = 26) {
  const maxD = prof[prof.length - 1][0], zs = prof.map(p => p[1]); const a = Math.min(...zs), b = Math.max(...zs), s = Math.max(30, b - a);
  const X = d => (d / maxD) * w, Y = z => h - 2 - ((z - a) / s) * (h - 4);
  const step = Math.max(1, Math.floor(prof.length / 60)); const pts = prof.filter((_, i) => i % step === 0).map(([d, z]) => `${X(d).toFixed(1)},${Y(z).toFixed(1)}`);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="M0,${h} L${pts.join(" L")} L${w},${h}Z"/><path d="M${pts.join(" L")}" vector-effect="non-scaling-stroke"/></svg>`;
}
