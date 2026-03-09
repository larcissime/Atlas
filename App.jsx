import { useState, useRef, useCallback, useEffect, useMemo } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// STORAGE SHIM — replaces window.storage (Claude artifact API) with calls to
// the local Express server so data persists across all devices on your network.
// ─────────────────────────────────────────────────────────────────────────────
const API = "/api/store";   // proxied through Vite → http://localhost:3001

const storage = {
  async get(key) {
    try {
      const r = await fetch(`${API}/${encodeURIComponent(key)}`);
      if (!r.ok) return null;
      const { value } = await r.json();
      return { value };
    } catch (_) { return null; }
  },
  async set(key, value) {
    try {
      await fetch(`${API}/${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      });
      return { value };
    } catch (_) { return null; }
  },
  async delete(key) {
    try {
      await fetch(`${API}/${encodeURIComponent(key)}`, { method: "DELETE" });
      return { deleted: true };
    } catch (_) { return null; }
  },
  async list(prefix = "") {
    try {
      const r = await fetch(`${API}?prefix=${encodeURIComponent(prefix)}`);
      const { keys } = await r.json();
      return { keys };
    } catch (_) { return { keys: [] }; }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// EMOTION → HUE
// ─────────────────────────────────────────────────────────────────────────────
const WORD_HUE = {
  anger:8,rage:4,fury:12,irritation:18,hostile:10,aggression:6,hate:5,
  love:340,affection:345,adoration:335,romance:330,tenderness:348,longing:320,
  fear:280,dread:275,anxiety:270,terror:265,paranoia:260,panic:268,
  sadness:220,grief:215,melancholy:225,sorrow:210,despair:218,mourning:213,
  joy:48,happiness:52,delight:44,euphoria:55,bliss:50,elation:46,
  trust:140,faith:145,loyalty:138,confidence:135,gratitude:150,security:142,
  anticipation:30,excitement:28,eagerness:32,hope:38,curiosity:35,expectation:33,
  disgust:105,revulsion:100,contempt:108,aversion:112,repulsion:103,
  surprise:195,wonder:200,awe:190,astonishment:205,amazement:198,
  submission:25,obedience:22,deference:20,compliance:27,surrender:24,
  control:245,dominance:250,authority:240,power:248,mastery:242,
  pride:42,arrogance:40,vanity:45,superiority:43,
  shame:15,guilt:17,remorse:13,embarrassment:20,humiliation:14,
  calm:175,serenity:180,peace:172,tranquility:178,stillness:176,
  courage:35,endurance:130,compassion:355,obsession:285,compulsion:288,
  isolation:230,numbness:215,performance:60,concealment:100,adaptation:155,
  inspiration:55,frustration:22,absorption:200,dissolution:270,emergence:140,
  liberation:350,reclamation:345,renewal:160,fragmentation:275,rebirth:145,
  vulnerability:310,ecstasy:330,merger:290,idealization:320,devotion:350,
  yearning:315,integration:155,unity:185,luminosity:58,void:240,
  denial:215,bargaining:32,acceptance:145,depletion:220,
  equanimity:175,discipline:245,reason:200,detachment:215,virtue:140,
  worry:270,avoidance:225,hypervigilance:265,rumination:222,catastrophe:10,
  tension:280,grandiosity:42,envy:108,entitlement:30,emptiness:220,
  resonance:340,overwhelm:270,attunement:345,boundary:240,
  uncertainty:215,becoming:140,liminality:280,transformation:145,awakening:48,
  safety:140,play:48,magic:55,belonging:145,neglect:220,
  confusion:215,release:145,chaos:10,dismemberment:270,
  acceleration:30,irritability:12,invincibility:42,crash:220,
  loss:215,tears:220,memory:140,jealousy:100,rejection:10,distance:230,
  vigilance:35,defiance:12,silencing:220,fatigue:220,
  burnout:10,dedication:140,presence:175,nurturing:140,protection:245,
  resistance:10,rebellion:8,subjugation:245,agency:140,freedom:195,
  doubt:215,clarity:185,restlessness:30,possession:245,
  devouring:8,suffocation:270,nourishment:140,smothering:285,
  silencing2:220,pleasing:340,mimicry:155,approval:52,
};

function wordToHue(word) {
  const k = word.toLowerCase().trim();
  if (WORD_HUE[k] !== undefined) return WORD_HUE[k];
  let h = 5381;
  for (let i = 0; i < k.length; i++) h = ((h << 5) + h) ^ k.charCodeAt(i);
  return Math.abs(h) % 360;
}

// Circular mean → single dominant hue for entire rose
function computeRoseHue(segments) {
  const words = (segments || []).filter(Boolean);
  if (!words.length) return 200;
  const hues = words.map(wordToHue);
  let sx = 0, cx = 0;
  for (const h of hues) { sx += Math.sin(h * Math.PI / 180); cx += Math.cos(h * Math.PI / 180); }
  const mean = Math.atan2(sx / hues.length, cx / hues.length) * 180 / Math.PI;
  return ((mean % 360) + 360) % 360;
}

// ─────────────────────────────────────────────────────────────────────────────
// PALETTE — all colored segments share one unified hue family
// customColors: optional array of 4 hex strings to override auto hue
// ─────────────────────────────────────────────────────────────────────────────
function makePalette(hue, customColors) {
  if (customColors && customColors.length === 4) {
    return {
      hue,
      seg: customColors,
      ivory: "#F5EFE3",
      center0: customColors[0],
      center1: customColors[1],
      center2: customColors[3],
    };
  }
  return {
    hue,
    seg: [0, 2, 4, 6].map((_, k) => {
      const shift = [-8, -3, 3, 8][k];
      return `hsl(${hue + shift},58%,36%)`;
    }),
    ivory: "#F5EFE3",
    center0: `hsl(${hue},44%,70%)`,
    center1: `hsl(${hue},58%,36%)`,
    center2: `hsl(${hue},70%,22%)`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// GRADIENT MODES — color is sampled at each colored segment's midpoint.
// Ivory segments are never touched. No overlay — just per-segment fill colors.
// ─────────────────────────────────────────────────────────────────────────────
const GRADIENT_MODES = [
  { id: "none",        label: "None" },
  { id: "radial_out",  label: "Radial · Center Out" },
  { id: "radial_in",   label: "Radial · Rim In" },
  { id: "wedge_in",    label: "Wedge · Rim → Centre" },
  { id: "wedge_sides", label: "Wedge · Sides → Centre" },
  { id: "linear_tb",   label: "Linear · Top → Bottom" },
  { id: "linear_lr",   label: "Linear · Left → Right" },
  { id: "linear_diag", label: "Linear · Diagonal" },
  { id: "angular",     label: "Angular · Rotational" },
];

// Parse a hex color to [r,g,b] 0-255
function hexToRgb(hex) {
  const h = hex.replace("#","");
  return [
    parseInt(h.slice(0,2),16),
    parseInt(h.slice(2,4),16),
    parseInt(h.slice(4,6),16),
  ];
}

// Build color stops array from 4 colors + weights (band widths).
// weights control how wide each color's band is in the 0-1 space.
// Transition zone between adjacent bands scales with the narrower band's width.
function buildGradientStops(colors, weights) {
  const w = (weights || [1,1,1,1]).map(v => Math.max(0.04, v));
  const total = w.reduce((a,b) => a+b, 0);
  const norm  = w.map(v => v / total);

  // Band boundaries
  const starts = [0];
  for (let i = 0; i < 3; i++) starts.push(starts[i] + norm[i]);
  const ends = [...starts.slice(1), 1];

  const stops = []; // { offset: 0-1, color: hex }

  for (let i = 0; i < 4; i++) {
    const s = starts[i], e = ends[i];
    const bandW = norm[i];
    const prevW = i > 0 ? norm[i-1] : null;
    const nextW = i < 3 ? norm[i+1] : null;

    // Transition zone size = 35% of the narrower adjacent band
    const zoneL = prevW !== null ? Math.min(bandW, prevW) * 0.35 : 0;
    const zoneR = nextW !== null ? Math.min(bandW, nextW) * 0.35 : 0;

    // Start of this band's solid core
    if (i === 0) {
      stops.push({ offset: s, color: colors[i] });
    } else {
      stops.push({ offset: s + zoneL, color: colors[i] });
    }
    // End of solid core
    if (i === 3) {
      stops.push({ offset: e, color: colors[i] });
    } else {
      stops.push({ offset: e - zoneR, color: colors[i] });
    }
  }

  // Insert transition midpoints between adjacent bands
  // These are automatically handled by linear interpolation between the stops above,
  // so no extra stops needed — SVG lerps between them naturally.
  return stops;
}

// Build SVG gradient def string for a given mode.
// Radial modes use userSpaceOnUse centered on (0,0) = the actual circle center in SVG coords.
// R is passed so radial gradients span exactly to the rim.
// "wedge_in" is handled per-segment (see buildWedgeGradientDef).
function buildGradientDef(id, mode, stops, R) {
  if (mode === "wedge_in") return null; // handled per-segment

  const toStr = arr => arr.map(s =>
    `<stop offset="${(s.offset*100).toFixed(2)}%" stop-color="${s.color}"/>`
  ).join("");

  const stopStr = toStr(stops);

  // Reversed stops for radial_in
  const revStops = [...stops].map(s => ({ offset: 1 - s.offset, color: s.color }))
    .sort((a,b) => a.offset - b.offset);
  const revStr = toStr(revStops);

  // userSpaceOnUse: coordinates are in the SVG's own coordinate system.
  // Circle is centered at (0,0) with radius R, so cx=0, cy=0, r=R is exact.
  if (mode === "radial_out")
    return `<radialGradient id="${id}" cx="0" cy="0" r="${R.toFixed(2)}" gradientUnits="userSpaceOnUse">${stopStr}</radialGradient>`;
  if (mode === "radial_in")
    return `<radialGradient id="${id}" cx="0" cy="0" r="${R.toFixed(2)}" gradientUnits="userSpaceOnUse">${revStr}</radialGradient>`;

  // Linear modes: span the full bounding box of the circle in userSpaceOnUse
  if (mode === "linear_tb")
    return `<linearGradient id="${id}" x1="0" y1="${-R.toFixed(2)}" x2="0" y2="${R.toFixed(2)}" gradientUnits="userSpaceOnUse">${stopStr}</linearGradient>`;
  if (mode === "linear_lr")
    return `<linearGradient id="${id}" x1="${-R.toFixed(2)}" y1="0" x2="${R.toFixed(2)}" y2="0" gradientUnits="userSpaceOnUse">${stopStr}</linearGradient>`;
  if (mode === "linear_diag") {
    const d = (R * 0.707).toFixed(2);
    return `<linearGradient id="${id}" x1="${-d}" y1="${-d}" x2="${d}" y2="${d}" gradientUnits="userSpaceOnUse">${stopStr}</linearGradient>`;
  }
  if (mode === "angular") {
    const d = (R * 0.707).toFixed(2);
    return `<linearGradient id="${id}" x1="${-d}" y1="${d}" x2="${d}" y2="${-d}" gradientUnits="userSpaceOnUse">${stopStr}</linearGradient>`;
  }
  return null;
}

// Build a per-segment linearGradient for "wedge_in" mode:
// runs from the outer rim tip of this segment (at its midpoint angle) inward to the center.
// stop offsets = t=0 at rim (outer edge), t=1 at centre — so color[0] is at rim.
function buildWedgeGradientDef(id, am, R, innerR, stops) {
  // Outer point along midpoint angle
  const ox = (Math.cos(am) * R).toFixed(3);
  const oy = (Math.sin(am) * R).toFixed(3);
  // Inner point (circle center)
  const ix = (Math.cos(am) * innerR).toFixed(3);
  const iy = (Math.sin(am) * innerR).toFixed(3);
  const stopStr = stops.map(s =>
    `<stop offset="${(s.offset*100).toFixed(2)}%" stop-color="${s.color}"/>`
  ).join("");
  return `<linearGradient id="${id}" x1="${ox}" y1="${oy}" x2="${ix}" y2="${iy}" gradientUnits="userSpaceOnUse">${stopStr}</linearGradient>`;
}

// Build two per-segment linearGradients for "wedge_sides" mode.
// The gradient runs perpendicular to the wedge's midpoint angle —
// from one side edge to the other, mirrored so both edges = Color[0]
// and the midpoint axis = Color[3]. Uses a clipPath per segment so only
// the relevant half of each gradient shows, then composited with a mask.
// Simpler approach: single gradient from left-edge to right-edge with
// mirrored stops: A-B-C-D-C-B-A across the segment width.
function buildWedgeSidesGradientDef(id, am, R, innerR, stops) {
  // Perpendicular direction to am (rotated 90°)
  const perpAngle = am + Math.PI / 2;
  // Half-width of segment at mid-radius: arc length ≈ (R+innerR)/2 * (PI/8)
  const midR = (R + innerR) / 2;
  const halfW = midR * (Math.PI / 8); // half the arc width at mid-radius

  const px = Math.cos(perpAngle);
  const py = Math.sin(perpAngle);
  // Gradient runs from -halfW on the perp axis to +halfW
  const x1 = (Math.cos(am) * midR - px * halfW).toFixed(3);
  const y1 = (Math.sin(am) * midR - py * halfW).toFixed(3);
  const x2 = (Math.cos(am) * midR + px * halfW).toFixed(3);
  const y2 = (Math.sin(am) * midR + py * halfW).toFixed(3);

  // Mirror the stops: A B C D C B A across 0%..100%
  // Original stops go left→mid; we mirror for mid→right
  const mirrorStops = [...stops].reverse().map(s => ({
    offset: 1 - s.offset,
    color: s.color,
  }));
  // Combined: original (0→0.5 scaled) + mirror (0.5→1 scaled)
  const combined = [
    ...stops.map(s => ({ offset: s.offset * 0.5, color: s.color })),
    ...mirrorStops.map(s => ({ offset: 0.5 + s.offset * 0.5, color: s.color })),
  ].sort((a,b) => a.offset - b.offset);

  const stopStr = combined.map(s =>
    `<stop offset="${(s.offset*100).toFixed(2)}%" stop-color="${s.color}"/>`
  ).join("");

  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">${stopStr}</linearGradient>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// FILIGREE RIM — seeded procedural silver ornament ring
// Each rose stores a rimSeed integer. buildFiligree(seed, R) returns an array
// of SVG element strings tightly packed around the circle at radius R.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// ROSE SVG  — pure SVG, optionally editable
// When onSegmentChange is provided, clicking a segment activates an inline
// <foreignObject> input overlaid exactly on the radial text.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// CENTRE MEDALLION — silver ornament replacing the colored center disc
// ─────────────────────────────────────────────────────────────────────────────
function buildCentreMedallion(innerR, uid) {
  const r  = innerR;
  const r2 = r * 0.68;
  const r3 = r * 0.38;
  const sv = (n) => n.toFixed(3);
  const N  = 8;
  const elems = [];

  elems.push(`<circle cx="0" cy="0" r="${sv(r)}" fill="url(#ctr-silver-${uid})" stroke="rgba(255,255,255,0.5)" stroke-width="0.8"/>`);

  for (let i = 0; i < N; i++) {
    const a  = (i / N) * Math.PI * 2;
    const pr = r * 0.55;
    const ph = r * 0.32;
    const pw = r * 0.15;
    const tip  = [Math.cos(a) * (pr + ph), Math.sin(a) * (pr + ph)];
    const base = [Math.cos(a) * (pr - ph * 0.3), Math.sin(a) * (pr - ph * 0.3)];
    const pa   = a + Math.PI / 2;
    const cl   = [base[0] + Math.cos(pa)*pw*0.7, base[1] + Math.sin(pa)*pw*0.7];
    const cr   = [base[0] - Math.cos(pa)*pw*0.7, base[1] - Math.sin(pa)*pw*0.7];
    elems.push(`<path d="M${sv(base[0])},${sv(base[1])} C${sv(cl[0])},${sv(cl[1])} ${sv(tip[0])},${sv(tip[1])} ${sv(tip[0])},${sv(tip[1])} C${sv(tip[0])},${sv(tip[1])} ${sv(cr[0])},${sv(cr[1])} ${sv(base[0])},${sv(base[1])}Z" fill="url(#ctr-silver-${uid})" stroke="rgba(255,255,255,0.45)" stroke-width="0.5"/>`);
  }

  elems.push(`<circle cx="0" cy="0" r="${sv(r2)}" fill="url(#ctr-silver-${uid})" stroke="rgba(255,255,255,0.4)" stroke-width="0.6"/>`);

  for (let i = 0; i < N; i++) {
    const a  = ((i + 0.5) / N) * Math.PI * 2;
    const dr = r * 0.57;
    const dx = Math.cos(a) * dr, dy = Math.sin(a) * dr;
    const ds = r * 0.1;
    const pa = a + Math.PI / 2;
    const top = [dx + Math.cos(a)*ds,       dy + Math.sin(a)*ds];
    const bot = [dx - Math.cos(a)*ds,       dy - Math.sin(a)*ds];
    const lft = [dx + Math.cos(pa)*ds*0.55, dy + Math.sin(pa)*ds*0.55];
    const rgt = [dx - Math.cos(pa)*ds*0.55, dy - Math.sin(pa)*ds*0.55];
    elems.push(`<path d="M${sv(top[0])},${sv(top[1])} L${sv(lft[0])},${sv(lft[1])} L${sv(bot[0])},${sv(bot[1])} L${sv(rgt[0])},${sv(rgt[1])}Z" fill="rgba(255,255,255,0.8)" stroke="rgba(160,150,138,0.5)" stroke-width="0.3"/>`);
  }

  elems.push(`<circle cx="0" cy="0" r="${sv(r3)}" fill="url(#ctr-silver-${uid})" stroke="rgba(255,255,255,0.55)" stroke-width="0.7"/>`);
  elems.push(`<ellipse cx="${sv(-r3*0.22)}" cy="${sv(-r3*0.28)}" rx="${sv(r3*0.42)}" ry="${sv(r3*0.24)}" fill="rgba(255,255,255,0.4)"/>`);
  elems.push(`<circle cx="0" cy="0" r="${sv(r3*0.35)}" fill="rgba(255,255,255,0.25)"/>`);

  return elems.join("");
}

function RoseSVG({ rose, size, onSegmentChange, query, hasVote, diffSegments, slotIdx, colorConfig }) {
  const sz       = size || 120;
  const segments = rose.segments || Array(8).fill("");
  const hue      = useMemo(() => computeRoseHue(segments), [segments.join("|")]);
  const cc       = colorConfig || rose.colorConfig;
  const palette  = useMemo(() => makePalette(hue, cc?.colors), [hue, (cc?.colors||[]).join()]);
  const gradMode = cc?.mode || "none";
  const gradWeights = cc?.weights || [1,1,1,1];
  const [editing, setEditing] = useState(null); // index of segment being edited

  const R      = sz * 0.44;
  const innerR = R * 0.26;
  const uid    = (slotIdx !== undefined ? `s${slotIdx}` : `r${rose.id}`).replace(/[^a-zA-Z0-9]/g, "_");
  const vb     = R + 14;

  let colorIdx = 0;
  const fills = segments.map((_, i) => {
    if (i % 2 !== 0) return palette.ivory;
    return palette.seg[colorIdx++] || palette.seg[0];
  });

  // Width of the input in SVG user units — fits the segment arc length at 62% R
  const inputW = R * 0.72;
  const inputH = Math.max(10, R * 0.145);  // input height scales with diagram

  return (
    <svg
      width={sz} height={sz}
      viewBox={`${-vb} ${-vb} ${vb*2} ${vb*2}`}
      style={{ display:"block", overflow:"visible",
               filter:"drop-shadow(0 6px 18px rgba(0,0,0,0.38)) drop-shadow(0 2px 4px rgba(0,0,0,0.22))" }}
    >
      <defs>
        <linearGradient id={`fil-silver-${uid}`} x1="0%" y1="0%" x2="60%" y2="100%">
          <stop offset="0%"   stopColor="#FFFFFF" stopOpacity="0.97"/>
          <stop offset="28%"  stopColor="#E0DCD4"/>
          <stop offset="55%"  stopColor="#ACAAA4"/>
          <stop offset="80%"  stopColor="#7C7A76"/>
          <stop offset="100%" stopColor="#9A9890" stopOpacity="0.9"/>
        </linearGradient>
        <radialGradient id={`ctr-silver-${uid}`} cx="35%" cy="28%" r="72%">
          <stop offset="0%"   stopColor="#FFFFFF" stopOpacity="0.98"/>
          <stop offset="22%"  stopColor="#F0EDE8"/>
          <stop offset="48%"  stopColor="#C8C4BE"/>
          <stop offset="72%"  stopColor="#94928E"/>
          <stop offset="100%" stopColor="#6A6866" stopOpacity="0.95"/>
        </radialGradient>
        <filter id={`fil-shadow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="rgba(0,0,0,0.55)" floodOpacity="1"/>
        </filter>
        <radialGradient id={`vig-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="60%"  stopColor="rgba(0,0,0,0)"/>
          <stop offset="100%" stopColor="rgba(0,0,0,0.15)"/>
        </radialGradient>
        {(() => {
          if (!cc?.colors || gradMode === "none") return null;
          const stops = buildGradientStops(cc.colors, gradWeights);
          if (gradMode === "wedge_in" || gradMode === "wedge_sides") {
            // Per-segment gradients — one def per colored segment
            const defs = [0,2,4,6].map(si => {
              const a0i = (si / 8) * Math.PI * 2 - Math.PI / 2;
              const a1i = ((si+1) / 8) * Math.PI * 2 - Math.PI / 2;
              const ami = (a0i + a1i) / 2;
              return gradMode === "wedge_in"
                ? buildWedgeGradientDef(`cgrad-${uid}-${si}`, ami, R, innerR, stops)
                : buildWedgeSidesGradientDef(`cgrad-${uid}-${si}`, ami, R, innerR, stops);
            }).join("");
            return <g dangerouslySetInnerHTML={{ __html: defs }}/>;
          }
          const defStr = buildGradientDef(`cgrad-${uid}`, gradMode, stops, R);
          if (!defStr) return null;
          return <g dangerouslySetInnerHTML={{ __html: defStr }}/>;
        })()}
      </defs>

      {/* ── Segments ── */}
      {segments.map((word, i) => {
        const a0 = (i / 8) * Math.PI * 2 - Math.PI / 2;
        const a1 = ((i+1) / 8) * Math.PI * 2 - Math.PI / 2;
        const am = (a0 + a1) / 2;

        const path = [
          `M ${(Math.cos(a0)*innerR).toFixed(2)},${(Math.sin(a0)*innerR).toFixed(2)}`,
          `L ${(Math.cos(a0)*R).toFixed(2)},${(Math.sin(a0)*R).toFixed(2)}`,
          `A ${R} ${R} 0 0 1 ${(Math.cos(a1)*R).toFixed(2)},${(Math.sin(a1)*R).toFixed(2)}`,
          `L ${(Math.cos(a1)*innerR).toFixed(2)},${(Math.sin(a1)*innerR).toFixed(2)}`,
          `A ${innerR} ${innerR} 0 0 0 ${(Math.cos(a0)*innerR).toFixed(2)},${(Math.sin(a0)*innerR).toFixed(2)}`,
          "Z"
        ].join(" ");

        const lx    = Math.cos(am) * R * 0.62;
        const ly    = Math.sin(am) * R * 0.62;
        // Colored segments reference the SVG gradient; ivory segments untouched
        const useGrad = i % 2 === 0 && gradMode !== "none" && cc?.colors;
        const gradId  = (gradMode === "wedge_in" || gradMode === "wedge_sides") ? `cgrad-${uid}-${i}` : `cgrad-${uid}`;
        const fill    = useGrad ? `url(#${gradId})` : fills[i];
        const tc    = i % 2 === 0 ? "rgba(255,255,255,0.92)" : "#3A2E20";
        const amDeg = am * 180 / Math.PI;
        const rot   = (amDeg > 90 && amDeg <= 270) || amDeg < -90
          ? amDeg + 180 : amDeg;
        const raw   = word || "···";
        const lbl   = raw.length > 12 ? raw.slice(0, 11) + "…" : raw;
        const fs    = Math.max(4, R * 0.115);  // scales with diagram size
        const isEditing = editing === i;

        // Does this segment match the search query?
        const matched = !!(query && word && word.toLowerCase().includes(query.toLowerCase().trim()));

        return (
          <g key={i}>
            <path d={path} fill={fill} stroke="rgba(255,255,255,0.18)" strokeWidth="0.5"/>
            <path d={path} fill={`url(#vig-${uid})`}/>

            {/* Search match highlight — glowing ring on the segment */}
            {matched && (
              <>
                <path d={path} fill="rgba(255,240,120,0.28)"/>
                <path d={path} fill="none" stroke="rgba(255,220,60,0.9)" strokeWidth="1.5"/>
              </>
            )}

            {/* Diff highlight — proposed change indicator */}
            {diffSegments && diffSegments[i] && (
              <>
                <path d={path} fill="rgba(90,180,90,0.22)"/>
                <path d={path} fill="none" stroke="rgba(60,160,60,0.85)" strokeWidth="1.5"/>
              </>
            )}

            {/* Clickable hit area over segment — only when editable */}
            {onSegmentChange && !isEditing && (
              <path d={path} fill="transparent"
                style={{ cursor:"text" }}
                onClick={e => { e.stopPropagation(); setEditing(i); }}
              />
            )}

            {/* Highlight ring when this segment is active */}
            {isEditing && (
              <path d={path} fill="rgba(255,255,255,0.18)"
                stroke="rgba(255,255,255,0.7)" strokeWidth="1.2"/>
            )}

            {/* Static label — hidden while editing this segment */}
            {!isEditing && (
              <text
                x={lx.toFixed(2)} y={ly.toFixed(2)}
                textAnchor="middle" dominantBaseline="middle"
                fontSize={fs} fill={tc}
                fontFamily="'Crimson Text',Georgia,serif"
                fontWeight={i % 2 === 0 ? "600" : "400"}
                transform={`rotate(${rot.toFixed(1)},${lx.toFixed(2)},${ly.toFixed(2)})`}
                style={{ userSelect:"none", pointerEvents:"none" }}
              >{lbl}</text>
            )}

            {/* Inline input via foreignObject — shown only when editing */}
            {isEditing && onSegmentChange && (
              <foreignObject
                x={lx - inputW / 2}
                y={ly - inputH / 2}
                width={inputW}
                height={inputH}
                transform={`rotate(${rot.toFixed(1)},${lx.toFixed(2)},${ly.toFixed(2)})`}
                style={{ overflow:"visible" }}
              >
                <input
                  xmlns="http://www.w3.org/1999/xhtml"
                  defaultValue={word === "···" ? "" : word}
                  autoFocus
                  onFocus={e => e.target.select()}
                  style={{
                    width: "100%", height: "100%",
                    background: "transparent",
                    border: "none", outline: "none",
                    textAlign: "center",
                    fontSize: `${fs}px`,
                    fontFamily: "'Crimson Text',Georgia,serif",
                    fontWeight: i % 2 === 0 ? "600" : "400",
                    color: tc,
                    padding: 0, margin: 0,
                    caretColor: tc,
                  }}
                  onBlur={e => {
                    const val = e.target.value.trim();
                    if (val !== word) onSegmentChange(i, val || "···");
                    setEditing(null);
                  }}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.target.blur();
                    }
                    // Tab → move to next segment
                    if (e.key === "Tab") {
                      e.preventDefault();
                      const val = e.target.value.trim();
                      if (val !== word) onSegmentChange(i, val || "···");
                      setEditing((i + (e.shiftKey ? 7 : 1)) % 8);
                    }
                    e.stopPropagation();
                  }}
                  onClick={e => e.stopPropagation()}
                />
              </foreignObject>
            )}
          </g>
        );
      })}

      {/* ── Static silver band ── */}
      <circle cx="0" cy="0" r={R + 5.5} fill="none" stroke="rgba(16,10,6,0.55)"     strokeWidth="6"/>
      <circle cx="0" cy="0" r={R + 5.5} fill="none" stroke={`url(#fil-silver-${uid})`} strokeWidth="4.2"/>
      <circle cx="0" cy="0" r={R + 5.5} fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="0.8"/>
      <circle cx="0" cy="0" r={R + 5.5} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.35"
        strokeDasharray="3 8"/>

      {/* ── Silver centre medallion ── */}
      <g dangerouslySetInnerHTML={{ __html: buildCentreMedallion(innerR, uid) }}/>

      {/* ── Vote notification bubble ── */}
      {hasVote && (() => {
        const bx = (vb * 0.62).toFixed(1);
        const by = (-vb * 0.62).toFixed(1);
        const br = (vb * 0.18).toFixed(1);
        return (
          <g>
            <circle cx={bx} cy={by} r={br} fill="#E8320A" stroke="#FAF7F0" strokeWidth="1.5"/>
            <text x={bx} y={by} textAnchor="middle" dominantBaseline="middle"
              fontSize={(vb * 0.13).toFixed(1)} fill="#FFF"
              fontFamily="system-ui,sans-serif" fontWeight="700"
              style={{ pointerEvents:"none" }}>!</text>
          </g>
        );
      })()}
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// HEX GRID MATH  (flat-top axial layout)
// ─────────────────────────────────────────────────────────────────────────────
const CELL = 148; // exact px distance between neighboring hex centers

// Flat-top axial to pixel. All 6 neighbors land exactly CELL px from center.
// flatTop(1,0)=(CELL,0), flatTop(0,1)=(CELL/2, CELL*sqrt(3)/2) — dist=CELL ✓
function hexToXY(q, r) {
  return {
    x: CELL * (q + r * 0.5),
    y: CELL * (r * Math.sqrt(3) / 2),
  };
}

// Correct outward hex spiral (verified zero duplicates for n=100).
// Ring k starts at axial (k,0) and walks 6 sides of length k.
// Direction set offset by 2 so ring-1 yields canonical 6 neighbors:
// (1,0),(0,1),(-1,1),(-1,0),(0,-1),(1,-1)
const SPIRAL_DIRS = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];

function buildSpiral(n) {
  const out = [{ q:0, r:0 }];
  let ring = 1;
  while (out.length < n) {
    let q = ring, r = 0;
    for (let s = 0; s < 6 && out.length < n; s++) {
      const [dq, dr] = SPIRAL_DIRS[(s + 2) % 6];
      for (let step = 0; step < ring && out.length < n; step++) {
        out.push({ q, r });
        q += dq;
        r += dr;
      }
    }
    ring++;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// HEX FIELD — The working centering architecture:
//   • outer div: clips, receives pointer events, position:relative
//   • inner "stage" div: position:absolute, top=50%, left=50%
//     → its origin (0,0) IS the viewport center
//   • pan offset applied via CSS transform on stage: translate(panX, panY)
//   • each rose: position:absolute at (wx,wy), translate(-50%,-50%)
//
//   Pan is stored in a ref and written directly to style — zero React renders
//   during drag, making it silky smooth on all devices.
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// HEX FIELD — true infinite torus grid
//
// ARCHITECTURE
//  • Positions live on a MATHEMATICAL TORUS: a rectangular supercell of the
//    hex lattice with dimensions (Px, Py). Every rose has exactly 6 neighbours
//    including across the boundary — verified by exhaustive check.
//  • N is chosen dynamically from viewport size so Px ≥ vpW and Py ≥ vpH.
//  • Each rose DOM node is positioned with:
//        screenX = mod(wx + pan.x,  Px)
//        screenY = mod(wy + pan.y,  Py)
//    This is a pure mod — the node teleports to the opposite edge seamlessly.
//  • There are no copies, no duplicate DOM nodes, no large static grids.
//    The number of nodes = 2*N² (e.g. 200 for a 1440p screen).
//  • Apple Watch depth: scale + opacity driven by distance from viewport centre.
//  • Zero React re-renders during drag — all writes go directly to el.style.
// ─────────────────────────────────────────────────────────────────────────────

const CELL_PX = 148;               // hex centre-to-centre distance, px
const S3      = Math.sqrt(3);

// Compute the smallest N such that the torus covers the viewport.
// Torus dimensions: Px = N*CELL_PX,  Py = N*CELL_PX*√3
function torusN(vpW, vpH) {
  return Math.max(4, Math.ceil(Math.max(vpW / CELL_PX, vpH / (CELL_PX * S3))));
}

// Generate all (x, y) positions on the N-torus in the fundamental domain [0,Px)×[0,Py).
// Returns { positions:[{x,y}], Px, Py }
function buildTorus(N) {
  const Px = N * CELL_PX;
  const Py = N * CELL_PX * S3;
  const pts = [];
  for (let r = 0; r < 2 * N; r++) {
    for (let q = -N; q < 2 * N; q++) {
      const x = CELL_PX * (q + r / 2);
      const y = CELL_PX * (r * S3 / 2);
      if (x >= 0 && x < Px - 0.001 && y >= 0 && y < Py - 0.001) {
        pts.push({ x, y });
      }
    }
  }
  return { positions: pts, Px, Py };
}

export function HexField({ roses, onSelectRose, query, votes }) {
  const clipRef  = useRef(null);
  const nodeRefs = useRef([]);           // index → DOM div
  const pan      = useRef({ x: 0, y: 0 });
  const drag     = useRef({ on: false, startX: 0, startY: 0, ox: 0, oy: 0 });
  const snapRaf  = useRef(null);
  const torusRef = useRef({ positions: [], Px: 1480, Py: 2563 });
  const vpRef    = useRef({ w: 800, h: 600 });
  const ROSE_PX  = 130;
  const MIN_SCALE = 0.52;
  const MIN_ALPHA = 0.32;

  // ── Build torus & assign rose content ───────────────────────────────────────
  // Each torus slot maps to rose[slotIndex % roses.length] for content.
  // torusCells is stable across pans — only rebuilt on resize or rose-list change.
  const torusCellsRef = useRef([]);   // ref, not state — never stale in closures
  const [torusCells,    setTorusCells] = useState([]);  // only for React render

  const rebuildTorus = useCallback((vpW, vpH) => {
    if (!roses.length) return;
    const N = torusN(vpW, vpH);
    const { positions, Px, Py } = buildTorus(N);
    torusRef.current = { Px, Py };
    const cells = positions.map((p, i) => ({
      ...roses[i % roses.length],
      slotIdx: i,
      wx: p.x,
      wy: p.y,
    }));
    torusCellsRef.current = cells;   // update ref immediately (no async)
    setTorusCells(cells);            // also update state so React re-renders nodes
  }, [roses]);

  // ── Position all nodes every frame (no React) ────────────────────────────────
  // Single-layer: one opacity write per node combining depth fade + edge fade.
  // Edge fade: smooth ramp over FADE_MARGIN px from the viewport boundary.
  // This means a rose is already fully transparent before it wraps — no pop.
  function positionAll() {
    const { Px, Py } = torusRef.current;
    const { w, h }   = vpRef.current;
    const px = pan.current.x, py = pan.current.y;
    const cx = w / 2, cy = h / 2;
    const maxDist   = Math.hypot(cx, cy) * 1.05;
    const FADE_MARGIN = ROSE_PX * 2;   // fade starts this many px before edge
    const CULL_MARGIN = ROSE_PX * 0.5; // hide entirely once this far outside

    for (let i = 0; i < nodeRefs.current.length; i++) {
      const el   = nodeRefs.current[i];
      const cell = torusCellsRef.current[i];
      if (!el || !cell) continue;

      // Modular screen position
      const rawX = cell.wx + px;
      const rawY = cell.wy + py;
      const sx = ((rawX % Px) + Px) % Px;
      const sy = ((rawY % Py) + Py) % Py;

      // Distance each axis is inside the viewport (negative = outside)
      const inX = Math.min(sx, w - sx);   // positive = inside, negative = outside
      const inY = Math.min(sy, h - sy);

      // Fully outside cull margin → hide entirely
      if (inX < -CULL_MARGIN || inY < -CULL_MARGIN) {
        if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden';
        continue;
      }
      if (el.style.visibility === 'hidden') el.style.visibility = '';

      // Edge fade: 0 at edge, ramps to 1 over FADE_MARGIN px inward
      // clamp(inX / FADE_MARGIN, 0, 1) * clamp(inY / FADE_MARGIN, 0, 1)
      const edgeX = Math.max(0, Math.min(1, inX / FADE_MARGIN));
      const edgeY = Math.max(0, Math.min(1, inY / FADE_MARGIN));
      // Smooth the ramp with smoothstep so it eases in/out
      const smoothX = edgeX * edgeX * (3 - 2 * edgeX);
      const smoothY = edgeY * edgeY * (3 - 2 * edgeY);
      const edgeFade = smoothX * smoothY;

      // Apple Watch depth
      const d     = Math.hypot(sx - cx, sy - cy);
      const t     = Math.min(1, d / maxDist);
      const scale = MIN_SCALE + (1 - MIN_SCALE) * (1 - t * t);
      const depth = MIN_ALPHA + (1 - MIN_ALPHA) * (1 - t);

      el.style.left          = sx + 'px';
      el.style.top           = sy + 'px';
      el.style.transform     = `translate(-50%,-50%) scale(${scale.toFixed(3)})`;
      el.style.opacity       = (depth * edgeFade).toFixed(3);
      el.style.pointerEvents = edgeFade > 0.5 ? '' : 'none';
    }
  }

  // ── Snap to nearest ──────────────────────────────────────────────────────────
  function snapToNearest() {
    if (snapRaf.current) { cancelAnimationFrame(snapRaf.current); snapRaf.current = null; }
    const { Px, Py } = torusRef.current;
    const { w, h }   = vpRef.current;
    const cx = w / 2, cy = h / 2;
    const px = pan.current.x, py = pan.current.y;

    let bestDist = Infinity, bestPanX = px, bestPanY = py;

    for (const cell of torusCellsRef.current) {
      const sx = ((( cell.wx + px) % Px) + Px) % Px;
      const sy = ((( cell.wy + py) % Py) + Py) % Py;
      const d  = Math.hypot(sx - cx, sy - cy);
      if (d < bestDist) {
        bestDist = d;
        // Target pan places this rose at viewport centre:
        //   mod(wx + targetPan, Px) = cx
        //   targetPan = cx - wx + k*Px  for integer k closest to current px
        const naiveX = cx - cell.wx;
        const naiveY = cy - cell.wy;
        bestPanX = naiveX + Math.round((px - naiveX) / Px) * Px;
        bestPanY = naiveY + Math.round((py - naiveY) / Py) * Py;
      }
    }

    const startX = px, startY = py;
    const dx = bestPanX - startX, dy = bestPanY - startY;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

    const duration = 340, t0 = performance.now();
    const tick = now => {
      const t    = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      pan.current = { x: startX + dx * ease, y: startY + dy * ease };
      positionAll();
      if (t < 1) snapRaf.current = requestAnimationFrame(tick);
      else        snapRaf.current = null;
    };
    snapRaf.current = requestAnimationFrame(tick);
  }

  // ── Pointer handlers ─────────────────────────────────────────────────────────
  const onPointerDown = useCallback(e => {
    if (e.button && e.button !== 0) return;
    if (snapRaf.current) { cancelAnimationFrame(snapRaf.current); snapRaf.current = null; }
    drag.current = { on: true, startX: e.clientX, startY: e.clientY,
                     ox: pan.current.x, oy: pan.current.y };
  }, []);

  const onPointerMove = useCallback(e => {
    if (!drag.current.on) return;
    pan.current = {
      x: drag.current.ox + (e.clientX - drag.current.startX),
      y: drag.current.oy + (e.clientY - drag.current.startY),
    };
    positionAll();
  }, []);

  const onPointerUp = useCallback(e => {
    drag.current.on = false;
    snapToNearest();
  }, []);

  const handleRoseTap = useCallback((rose, e) => {
    e.stopPropagation();
    const dx = e.clientX - drag.current.startX;
    const dy = e.clientY - drag.current.startY;
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) onSelectRose(rose);
  }, [onSelectRose]);

  // ── Mount + resize ────────────────────────────────────────────────────────────
  useEffect(() => {
    const el = clipRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      vpRef.current = { w, h };
      rebuildTorus(w, h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const blockScroll = ev => ev.preventDefault();
    el.addEventListener('touchmove', blockScroll, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('touchmove', blockScroll); };
  }, [rebuildTorus]);

  // Position after torus rebuild completes (torusCells state update)
  useEffect(() => {
    nodeRefs.current = nodeRefs.current.slice(0, torusCells.length);
    positionAll();
  }, [torusCells]); // eslint-disable-line

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <div
      ref={clipRef}
      style={{
        position: 'relative', width: '100%', height: '100%',
        overflow: 'hidden', cursor: 'grab', userSelect: 'none',
        touchAction: 'none',
        background: 'radial-gradient(ellipse 130% 110% at 50% 48%, #F9F4EC 0%, #EDE5D6 58%, #DDD4C4 100%)',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.03,
        backgroundImage: 'radial-gradient(circle,#4A3828 1.2px,transparent 1.2px)',
        backgroundSize: '30px 30px',
      }}/>
      {torusCells.map((cell, i) => (
        <div
          key={cell.slotIdx}
          ref={el => { nodeRefs.current[i] = el; }}
          style={{
            position: 'absolute', left: 0, top: 0,
            width: ROSE_PX, height: ROSE_PX,
            transformOrigin: '50% 50%',
            cursor: 'pointer',
            willChange: 'transform, opacity, left, top',
          }}
          onPointerUp={e => handleRoseTap(cell, e)}
        >
          <RoseSVG rose={cell} size={ROSE_PX} query={query} hasVote={!!(votes[cell.id])} slotIdx={cell.slotIdx}/>
          <div style={{
            position: 'absolute', bottom: -15, left: '50%',
            transform: 'translateX(-50%)', fontSize: 9.5,
            color: '#6B5A48', fontFamily: "'Crimson Text',Georgia,serif",
            fontStyle: 'italic', whiteSpace: 'nowrap', pointerEvents: 'none',
            opacity: 0.75, maxWidth: ROSE_PX + 20,
            overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'center',
          }}>{cell.title}</div>
        </div>
      ))}
    </div>
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// DEFAULT DATA
// ─────────────────────────────────────────────────────────────────────────────
const DEFAULT_ROSES = [
  { id:1,  title:"Plutchik's Wheel",      tags:["classical","fundamental"],
    segments:["Joy","Trust","Fear","Surprise","Sadness","Disgust","Anger","Anticipation"] },
  { id:2,  title:"The Shadow Self",       tags:["jungian","depth"],
    segments:["Rage","Control","Dread","Obsession","Grief","Revulsion","Fury","Compulsion"] },
  { id:3,  title:"Radiant Presence",      tags:["positive","growth"],
    segments:["Serenity","Love","Confidence","Wonder","Delight","Faith","Hope","Gratitude"] },
  { id:4,  title:"Attachment Patterns",   tags:["relational","psychology"],
    segments:["Longing","Jealousy","Devotion","Abandonment","Merger","Rejection","Idealization","Distance"] },
  { id:5,  title:"The Warrior's Circle",  tags:["archetypal","strength"],
    segments:["Courage","Dominance","Vigilance","Aggression","Endurance","Pride","Defiance","Power"] },
  { id:6,  title:"Liminal States",        tags:["transition","threshold"],
    segments:["Uncertainty","Becoming","Dissolution","Emergence","Liminality","Transformation","Release","Awakening"] },
  { id:7,  title:"The Inner Child",       tags:["developmental","innocence"],
    segments:["Curiosity","Delight","Fear","Safety","Wonder","Play","Longing","Joy"] },
  { id:8,  title:"Social Masking",        tags:["persona","social"],
    segments:["Performance","Compliance","Approval","Submission","Concealment","Adaptation","Mimicry","Pleasing"] },
  { id:9,  title:"Creative Flow",         tags:["inspiration","art"],
    segments:["Inspiration","Frustration","Euphoria","Doubt","Absorption","Pride","Restlessness","Clarity"] },
  { id:10, title:"Grief's Compass",       tags:["loss","mourning"],
    segments:["Denial","Anger","Bargaining","Despair","Acceptance","Yearning","Numbness","Integration"] },
  { id:11, title:"Erotic Constellation",  tags:["desire","intimacy"],
    segments:["Desire","Vulnerability","Ecstasy","Shame","Surrender","Possession","Tenderness","Distance"] },
  { id:12, title:"The Stoic Mind",        tags:["philosophy","resilience"],
    segments:["Equanimity","Discipline","Acceptance","Reason","Detachment","Virtue","Endurance","Presence"] },
  { id:13, title:"Anxiety Spectrum",      tags:["clinical","fear"],
    segments:["Worry","Panic","Avoidance","Hypervigilance","Rumination","Catastrophe","Dread","Tension"] },
  { id:14, title:"Narcissistic Orbit",    tags:["pathology","ego"],
    segments:["Grandiosity","Envy","Entitlement","Shame","Rage","Contempt","Emptiness","Superiority"] },
  { id:15, title:"The Empath's Field",    tags:["sensitivity","feeling"],
    segments:["Resonance","Overwhelm","Compassion","Merger","Absorption","Depletion","Attunement","Boundary"] },
  { id:16, title:"Mystical States",       tags:["transpersonal","spiritual"],
    segments:["Unity","Dissolution","Awe","Terror","Bliss","Void","Luminosity","Surrender"] },
  { id:17, title:"Masculine Wound",       tags:["gender","healing"],
    segments:["Shame","Isolation","Rage","Numbness","Performance","Vulnerability","Grief","Awakening"] },
  { id:18, title:"Feminine Rage",         tags:["gender","power"],
    segments:["Fury","Silencing","Reclamation","Grief","Power","Defiance","Sorrow","Liberation"] },
  { id:19, title:"The Healer's Cross",    tags:["vocation","service"],
    segments:["Compassion","Burnout","Dedication","Despair","Hope","Fatigue","Presence","Renewal"] },
  { id:20, title:"Childhood Imprints",    tags:["developmental","memory"],
    segments:["Wonder","Terror","Belonging","Abandonment","Magic","Shame","Safety","Neglect"] },
  { id:21, title:"Dissolution States",    tags:["crisis","transformation"],
    segments:["Confusion","Release","Fragmentation","Emergence","Chaos","Surrender","Dismemberment","Rebirth"] },
  { id:22, title:"Mania's Arc",           tags:["clinical","mood"],
    segments:["Euphoria","Grandiosity","Acceleration","Irritability","Invincibility","Crash","Depletion","Shame"] },
  { id:23, title:"Grief & Renewal",       tags:["healing","cycle"],
    segments:["Loss","Tears","Emptiness","Acceptance","Memory","Gratitude","Hope","Rebirth"] },
  { id:24, title:"Power Dynamics",        tags:["social","politics"],
    segments:["Authority","Resistance","Compliance","Rebellion","Control","Freedom","Subjugation","Agency"] },
  { id:25, title:"Maternal Archetype",    tags:["archetypal","feminine"],
    segments:["Nurturing","Devouring","Protection","Suffocation","Love","Abandonment","Nourishment","Smothering"] },
];

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS — countdown display
// ─────────────────────────────────────────────────────────────────────────────
function useCountdown(expiresAt) {
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    const tick = () => setRemaining(Math.max(0, expiresAt - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  const h = Math.floor(remaining / 3600000);
  const m = Math.floor((remaining % 3600000) / 60000);
  const s = Math.floor((remaining % 60000) / 1000);
  return remaining > 0
    ? `${h}h ${String(m).padStart(2,'0')}m ${String(s).padStart(2,'0')}s`
    : "Expired";
}

// ─────────────────────────────────────────────────────────────────────────────
// SEGMENT DEFINITIONS — calls Claude API for psychological definitions
// ─────────────────────────────────────────────────────────────────────────────
function SegmentDefinitions({ segments }) {
  const [defs,    setDefs]    = useState(null);   // {word: definition}
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState(null);
  const abortRef = useRef(null);

  const words = useMemo(
    () => segments.filter(s => s && s !== "···").map(s => s.trim()),
    [segments.join("|")]
  );

  useEffect(() => {
    if (!words.length) { setDefs(null); return; }
    // Cancel any in-flight request
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    const prompt = `You are a concise psychological dictionary. For each of the following emotion or psychological state words, write exactly one sentence (max 18 words) describing what it means as a felt inner experience — not a clinical definition, but a lived, embodied sense of the word. Be evocative and precise.

Words: ${words.join(", ")}

Respond ONLY with a JSON object mapping each word (exactly as given) to its one-sentence definition. No preamble, no markdown, no backticks. Example format:
{"Joy":"A warm expansive feeling of aliveness that wants to move outward."}`;

    fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        messages: [{ role: "user", content: prompt }],
      }),
    })
      .then(r => r.json())
      .then(data => {
        const text = (data.content || [])
          .filter(b => b.type === "text").map(b => b.text).join("");
        try {
          const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
          setDefs(parsed);
        } catch(_) {
          setError("Could not parse definitions.");
        }
        setLoading(false);
      })
      .catch(e => {
        if (e.name !== "AbortError") { setError("Failed to load definitions."); setLoading(false); }
      });

    return () => controller.abort();
  }, [words.join("|")]); // eslint-disable-line

  if (!words.length) return null;

  const font = "'Crimson Text',Georgia,serif";

  return (
    <div style={{ marginTop:28, borderTop:"1px solid rgba(0,0,0,0.07)", paddingTop:20 }}>
      <div style={{ fontSize:10, letterSpacing:"0.12em", textTransform:"uppercase",
                    color:"#AAA", marginBottom:14 }}>Segment Meanings</div>

      {loading && (
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          {words.map((w, i) => (
            <div key={i} style={{ display:"flex", gap:10, alignItems:"flex-start" }}>
              <div style={{ width:70, height:13, borderRadius:4,
                            background:"rgba(0,0,0,0.07)", flexShrink:0,
                            animation:"pulse 1.4s ease-in-out infinite" }}/>
              <div style={{ flex:1, height:13, borderRadius:4,
                            background:"rgba(0,0,0,0.05)",
                            animation:"pulse 1.4s ease-in-out infinite",
                            animationDelay:`${i*0.08}s` }}/>
            </div>
          ))}
          <style>{`@keyframes pulse{0%,100%{opacity:.5}50%{opacity:1}}`}</style>
        </div>
      )}

      {error && (
        <p style={{ fontSize:12, color:"#C08080", fontStyle:"italic" }}>{error}</p>
      )}

      {!loading && defs && (
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          {words.map((word, i) => (
            <div key={i} style={{ display:"flex", gap:10, alignItems:"baseline" }}>
              <span style={{
                fontFamily: font, fontWeight:600, fontSize:13,
                color:"#3A2E20", flexShrink:0, minWidth:90,
                fontStyle:"italic",
              }}>{word}</span>
              <span style={{
                fontFamily: font, fontSize:13, color:"#6B5A48",
                lineHeight:1.5,
              }}>{defs[word] || "—"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// COLOR EDITOR — 4-color palette picker + gradient mode + per-color weight sliders
// colorConfig: { colors:[4 hex], mode: string, weights:[4 floats 0-1] }
// onChange(newConfig)
// ─────────────────────────────────────────────────────────────────────────────
const DEFAULT_COLOR_CONFIG = { colors: null, mode: "none", weights: [1, 1, 1, 1] };

function hexToHsl(hex) {
  let r = parseInt(hex.slice(1,3),16)/255;
  let g = parseInt(hex.slice(3,5),16)/255;
  let b = parseInt(hex.slice(5,7),16)/255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b);
  let h, s, l = (max+min)/2;
  if (max === min) { h = s = 0; }
  else {
    const d = max - min;
    s = l > 0.5 ? d/(2-max-min) : d/(max+min);
    switch(max) {
      case r: h = ((g-b)/d + (g<b?6:0))/6; break;
      case g: h = ((b-r)/d + 2)/6; break;
      default: h = ((r-g)/d + 4)/6;
    }
  }
  return [Math.round(h*360), Math.round(s*100), Math.round(l*100)];
}

function ColorEditor({ hue, colorConfig, onChange }) {
  const initColors = colorConfig?.colors || [0,2,4,6].map((_, k) => {
    const shift = [-8,-3,3,8][k];
    const h2 = ((hue + shift) % 360 + 360) % 360;
    // Convert hsl to hex for the color picker
    const s = 58, l = 36;
    const c = (1 - Math.abs(2*l/100 - 1)) * s/100;
    const x = c * (1 - Math.abs((h2/60)%2 - 1));
    const m = l/100 - c/2;
    let rr,gg,bb;
    if (h2<60){rr=c;gg=x;bb=0} else if(h2<120){rr=x;gg=c;bb=0}
    else if(h2<180){rr=0;gg=c;bb=x} else if(h2<240){rr=0;gg=x;bb=c}
    else if(h2<300){rr=x;gg=0;bb=c} else{rr=c;gg=0;bb=x}
    const toHex = v => Math.round((v+m)*255).toString(16).padStart(2,"0");
    return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
  });

  const [colors,  setColors]  = useState(initColors);
  const [mode,    setMode]    = useState(colorConfig?.mode    || "none");
  const [weights, setWeights] = useState(colorConfig?.weights || [1,1,1,1]);
  const [open,    setOpen]    = useState(false);

  // Propagate changes upward
  useEffect(() => {
    onChange({ colors, mode, weights });
  }, [colors.join(), mode, weights.join()]);

  const font = "'Crimson Text',Georgia,serif";

  const colorLabels = ["Color A","Color B","Color C","Color D"];

  if (!open) return (
    <button onClick={() => setOpen(true)}
      style={{ marginTop:18, width:"100%", padding:"10px 0", borderRadius:10,
               border:"1px dashed rgba(42,32,24,0.25)", background:"transparent",
               cursor:"pointer", fontFamily:font, fontSize:13,
               color:"#7A6858", letterSpacing:"0.06em",
               display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
      <span style={{ display:"flex", gap:4 }}>
        {colors.map((c,i) => (
          <span key={i} style={{ width:12, height:12, borderRadius:"50%",
            background:c, display:"inline-block",
            opacity: weights[i], border:"1px solid rgba(0,0,0,0.15)" }}/>
        ))}
      </span>
      Colour & Gradient
    </button>
  );

  return (
    <div style={{ marginTop:18, borderRadius:12, border:"1px solid rgba(42,32,24,0.18)",
                  overflow:"hidden" }}>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                    padding:"10px 14px", background:"rgba(42,32,24,0.05)",
                    borderBottom:"1px solid rgba(42,32,24,0.1)" }}>
        <span style={{ fontFamily:font, fontSize:13, color:"#3A2E20",
                       fontWeight:600, letterSpacing:"0.05em" }}>Colour & Gradient</span>
        <div style={{ display:"flex", gap:8, alignItems:"center" }}>
          <button onClick={() => {
            const autoC = [0,2,4,6].map((_, k) => {
              const shift = [-8,-3,3,8][k];
              const h2 = ((hue + shift) % 360 + 360) % 360;
              const s2 = 58, l2 = 36;
              const c2 = (1 - Math.abs(2*l2/100 - 1)) * s2/100;
              const x2 = c2 * (1 - Math.abs((h2/60)%2 - 1));
              const m2 = l2/100 - c2/2;
              let rr,gg,bb;
              if(h2<60){rr=c2;gg=x2;bb=0}else if(h2<120){rr=x2;gg=c2;bb=0}
              else if(h2<180){rr=0;gg=c2;bb=x2}else if(h2<240){rr=0;gg=x2;bb=c2}
              else if(h2<300){rr=x2;gg=0;bb=c2}else{rr=c2;gg=0;bb=x2}
              const toHex = v => Math.round((v+m2)*255).toString(16).padStart(2,"0");
              return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
            });
            setColors(autoC); setWeights([1,1,1,1]); setMode("none");
          }} style={{ padding:"4px 10px", borderRadius:6, border:"1px solid #CCC5B8",
                      background:"none", cursor:"pointer", fontFamily:font,
                      fontSize:11, color:"#888", letterSpacing:"0.04em" }}>
            Reset
          </button>
          <button onClick={() => setOpen(false)}
            style={{ background:"none", border:"none", cursor:"pointer", color:"#AAA", fontSize:16 }}>✕</button>
        </div>
      </div>

      <div style={{ padding:"14px 14px 18px" }}>

        {/* 4 color pickers */}
        <div style={{ fontSize:10, letterSpacing:"0.12em", textTransform:"uppercase",
                      color:"#AAA", marginBottom:10 }}>Colours · Slider = Band Width</div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:16 }}>
          {colors.map((col, i) => (
            <div key={i} style={{ display:"flex", flexDirection:"column", gap:5 }}>
              <div style={{ display:"flex", alignItems:"center", gap:7 }}>
                {/* Color swatch / picker trigger */}
                <label style={{ position:"relative", cursor:"pointer", flexShrink:0 }}>
                  <div style={{ width:28, height:28, borderRadius:6, background:col,
                                border:"2px solid rgba(0,0,0,0.15)",
                                boxShadow:"0 1px 4px rgba(0,0,0,0.18)" }}/>
                  <input type="color" value={col}
                    onChange={e => { const nc=[...colors]; nc[i]=e.target.value; setColors(nc); }}
                    style={{ position:"absolute", opacity:0, inset:0, width:"100%",
                             height:"100%", cursor:"pointer", border:"none", padding:0 }}/>
                </label>
                <span style={{ fontFamily:font, fontSize:12, color:"#5A4A38" }}>{colorLabels[i]}</span>
              </div>
              {/* Opacity/weight slider */}
              <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                <input type="range" min="0" max="1" step="0.01"
                  value={weights[i]}
                  onChange={e => { const nw=[...weights]; nw[i]=parseFloat(e.target.value); setWeights(nw); }}
                  style={{ flex:1, accentColor: col, height:3, cursor:"pointer" }}/>
                <span style={{ fontFamily:font, fontSize:11, color:"#AAA", minWidth:28, textAlign:"right" }}>
                  {Math.round(weights[i]*100)}<span style={{fontSize:9}}>w</span>
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Gradient mode selector */}
        <div style={{ fontSize:10, letterSpacing:"0.12em", textTransform:"uppercase",
                      color:"#AAA", marginBottom:8 }}>Gradient Mode</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
          {GRADIENT_MODES.map(m => (
            <button key={m.id} onClick={() => setMode(m.id)}
              style={{ padding:"5px 11px", borderRadius:20,
                       border: mode===m.id ? "1px solid #2A2018" : "1px solid rgba(0,0,0,0.12)",
                       background: mode===m.id ? "#2A2018" : "transparent",
                       color: mode===m.id ? "#FAF7F0" : "#7A6858",
                       cursor:"pointer", fontFamily:font, fontSize:11,
                       letterSpacing:"0.04em", whiteSpace:"nowrap" }}>
              {m.label}
            </button>
          ))}
        </div>

      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MODAL EDITOR — with voting panel
// ─────────────────────────────────────────────────────────────────────────────
function RoseModal({ rose, onClose, onSave, isNew, vote, onProposeVote, onCastVote, userId }) {
  const [title,       setTitle]       = useState(rose?.title    || "");
  const [segments,    setSegments]    = useState(rose?.segments || Array(8).fill(""));
  const [tags,        setTags]        = useState((rose?.tags||[]).join(", "));
  const [colorConfig, setColorConfig] = useState(rose?.colorConfig || null);
  const [tab,         setTab]         = useState(vote ? "vote" : "edit"); // "edit" | "vote"
  const hue     = useMemo(() => computeRoseHue(segments), [segments.join("|")]);
  const preview = useMemo(() => ({ ...rose, title, segments, colorConfig, id: rose?.id||"prev" }), [rose, title, segments, colorConfig]);
  const countdown = useCountdown(vote?.expiresAt || 0);
  const hasVoted  = vote && userId && (vote.voters||[]).includes(userId);
  const total     = vote ? (vote.yes + vote.no) : 0;
  const isDirty   = title !== rose?.title ||
    segments.some((s,i) => s !== (rose?.segments||[])[i]) ||
    tags !== (rose?.tags||[]).join(", ");

  const S = {  // shared style tokens
    label: { display:"block", fontSize:10, letterSpacing:"0.12em", color:"#AAA",
             marginBottom:5, textTransform:"uppercase" },
    input: { width:"100%", padding:"9px 13px", borderRadius:8, border:"1px solid #DDD5C8",
             background:"#FFF", fontFamily:"'Crimson Text',Georgia,serif", fontSize:15,
             color:"#2A2018", outline:"none", boxSizing:"border-box" },
  };

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position:"fixed", inset:0, background:"rgba(22,16,10,0.78)",
               backdropFilter:"blur(12px)", display:"flex", alignItems:"center",
               justifyContent:"center", zIndex:1000, padding:16, boxSizing:"border-box" }}>
      <div style={{ background:"#FAF7F0", borderRadius:18, padding:28, maxWidth:600, width:"100%",
                    maxHeight:"90dvh", overflowY:"auto",
                    boxShadow:"0 48px 96px rgba(0,0,0,0.42), 0 0 0 1px rgba(180,168,148,0.22)",
                    animation:"slideUp 0.28s cubic-bezier(0.34,1.56,0.64,1)" }}>

        {/* ── Header ── */}
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
          <h2 style={{ fontFamily:"'Crimson Text',Georgia,serif", fontSize:21,
                       fontStyle:"italic", color:"#2A2018", fontWeight:600 }}>
            {isNew ? "New Rose of Leary" : rose?.title}
          </h2>
          <button onClick={onClose}
            style={{ background:"none", border:"none", cursor:"pointer", color:"#AAA", fontSize:20 }}>✕</button>
        </div>

        {/* ── Tabs (only shown when not creating a new rose) ── */}
        {!isNew && (
          <div style={{ display:"flex", gap:0, marginBottom:20, borderRadius:10, overflow:"hidden",
                        border:"1px solid #DDD5C8" }}>
            {["edit","vote"].map(t => (
              <button key={t} onClick={() => setTab(t)}
                style={{ flex:1, padding:"8px 0", border:"none", cursor:"pointer",
                         fontFamily:"'Crimson Text',Georgia,serif", fontSize:13,
                         letterSpacing:"0.06em", textTransform:"uppercase",
                         background: tab===t ? "#2A2018" : "transparent",
                         color: tab===t ? "#FAF7F0" : "#7A6858",
                         position:"relative" }}>
                {t === "vote" ? "Vote" : "Edit"}
                {t === "vote" && vote && (
                  <span style={{ position:"absolute", top:4, right:8,
                    width:8, height:8, borderRadius:"50%",
                    background:"#E8320A", display:"block" }}/>
                )}
              </button>
            ))}
          </div>
        )}

        {/* ════════════════ EDIT TAB ════════════════ */}
        {(tab === "edit" || isNew) && (<>
          <div style={{ display:"flex", flexDirection:"column", alignItems:"center", marginBottom:20 }}>
            <RoseSVG rose={preview} size={300}
              colorConfig={colorConfig}
              onSegmentChange={(i, val) => { const s=[...segments]; s[i]=val; setSegments(s); }}/>
            <p style={{ marginTop:10, fontSize:11, color:"#B0A898",
                        fontFamily:"'Crimson Text',Georgia,serif", fontStyle:"italic" }}>
              Click a segment to edit · Tab to move between segments
            </p>

          </div>

          <div style={{ marginBottom:14 }}>
            <label style={S.label}>Title</label>
            <input value={title} onChange={e=>setTitle(e.target.value)}
              placeholder="Name this rose…" style={S.input}/>
          </div>

          <label style={S.label}>Tags</label>
          <input value={tags} onChange={e=>setTags(e.target.value)}
            placeholder="psychology, jungian…"
            style={{ ...S.input, marginBottom:0 }}/>

          <ColorEditor
            hue={hue}
            colorConfig={colorConfig}
            onChange={cfg => setColorConfig(cfg)}
          />

          <div style={{ marginBottom:22 }}/>

          <div style={{ display:"flex", gap:9, justifyContent:"flex-end" }}>
            <button onClick={onClose}
              style={{ padding:"9px 18px", borderRadius:8, border:"1px solid #CCC5B8",
                       background:"none", cursor:"pointer", fontFamily:"'Crimson Text',Georgia,serif",
                       fontSize:14, color:"#888" }}>Cancel</button>

            {/* If editing an existing rose and there are changes, offer to propose a vote */}
            {!isNew && isDirty && !vote && (
              <button onClick={() => {
                onProposeVote({
                  title: title||"Untitled Rose",
                  segments: segments.map(s=>s.trim()||"···"),
                  tags: tags.split(",").map(t=>t.trim()).filter(Boolean),
                  colorConfig: colorConfig || null,
                  });
                setTab("vote");
              }} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #C8880A",
                          background:"rgba(232,130,10,0.08)", cursor:"pointer",
                          fontFamily:"'Crimson Text',Georgia,serif", fontSize:14,
                          color:"#8A5A00", letterSpacing:"0.04em" }}>
                Propose Vote
              </button>
            )}

            <button onClick={() => {
              onSave({ ...rose,
                title: title||"Untitled Rose",
                segments: segments.map(s=>s.trim()||"···"),
                tags: tags.split(",").map(t=>t.trim()).filter(Boolean),
                colorConfig: colorConfig || null,
              });
              onClose();
            }} style={{ padding:"9px 22px", borderRadius:8, border:"none",
                        background:"linear-gradient(135deg,#2A2018,#4A3828)", cursor:"pointer",
                        fontFamily:"'Crimson Text',Georgia,serif", fontSize:14,
                        color:"#FAF7F0", letterSpacing:"0.04em" }}>
              {isNew ? "Create Rose" : "Save Directly"}
            </button>
          </div>

          <SegmentDefinitions segments={segments}/>
        </>)}

        {/* ════════════════ VOTE TAB ════════════════ */}
        {tab === "vote" && !isNew && (<>
          {!vote ? (
            <div style={{ textAlign:"center", padding:"40px 0", color:"#B0A090" }}>
              <div style={{ fontSize:36, marginBottom:12, opacity:0.3 }}>◎</div>
              <p style={{ fontStyle:"italic", fontSize:15 }}>No active vote on this rose.</p>
              <p style={{ fontSize:12, marginTop:8 }}>Switch to Edit, make changes, then tap <strong>Propose Vote</strong>.</p>
            </div>
          ) : (<>
            {/* ── Vote header ── */}
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                          marginBottom:16, padding:"10px 14px", borderRadius:10,
                          background:"rgba(232,130,10,0.08)", border:"1px solid rgba(200,130,10,0.25)" }}>
              <div>
                <div style={{ fontSize:11, letterSpacing:"0.1em", textTransform:"uppercase",
                               color:"#8A5A00", marginBottom:2 }}>Active Vote</div>
                <div style={{ fontSize:13, color:"#5A3A00", fontFamily:"'Crimson Text',Georgia,serif" }}>
                  {countdown}
                </div>
              </div>
              <div style={{ textAlign:"right" }}>
                <div style={{ fontSize:18, fontWeight:700, color:"#2A2018" }}>
                  {vote.yes} <span style={{ color:"#5A9A5A" }}>Yes</span>
                  {" · "}
                  {vote.no} <span style={{ color:"#C05050" }}>No</span>
                </div>
                <div style={{ fontSize:11, color:"#AAA" }}>{total} vote{total!==1?"s":""}</div>
              </div>
            </div>

            {/* ── Side-by-side: current vs proposed ── */}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:16 }}>
              {[
                { label:"Current", roseData: rose, dimmed: true },
                { label:"Proposed", roseData: { ...rose, ...vote.proposed }, dimmed: false },
              ].map(({ label, roseData, dimmed }) => (
                <div key={label} style={{ display:"flex", flexDirection:"column", alignItems:"center" }}>
                  <div style={{ fontSize:10, letterSpacing:"0.1em", textTransform:"uppercase",
                                 color: dimmed ? "#AAA" : "#8A5A00", marginBottom:6 }}>{label}</div>
                  <div style={{ opacity: dimmed ? 0.55 : 1 }}>
                    <RoseSVG
                      rose={roseData}
                      size={140}
                      query={null}
                      /* highlight segments that differ */
                      diffSegments={
                        roseData.segments.map((s,i) =>
                          s !== (rose.segments||[])[i]
                        )
                      }
                    />
                  </div>
                  {roseData.title !== rose.title && (
                    <div style={{ marginTop:6, fontSize:11,
                                   fontFamily:"'Crimson Text',Georgia,serif",
                                   fontStyle:"italic",
                                   color: dimmed ? "#AAA" : "#2A2018" }}>
                      {roseData.title}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* ── Changed segments list ── */}
            {vote.proposed.segments && (() => {
              const changes = vote.proposed.segments
                .map((s,i) => ({ i, from: rose.segments[i], to: s }))
                .filter(c => c.from !== c.to);
              return changes.length > 0 ? (
                <div style={{ marginBottom:16, padding:"10px 14px", borderRadius:8,
                               background:"rgba(0,0,0,0.03)", fontSize:12,
                               fontFamily:"'Crimson Text',Georgia,serif" }}>
                  {changes.map(c => (
                    <div key={c.i} style={{ display:"flex", gap:8, alignItems:"center", marginBottom:3 }}>
                      <span style={{ color:"#C05050", textDecoration:"line-through" }}>{c.from}</span>
                      <span style={{ color:"#AAA" }}>→</span>
                      <span style={{ color:"#5A9A5A", fontWeight:600 }}>{c.to}</span>
                    </div>
                  ))}
                  {vote.proposed.title !== rose.title && (
                    <div style={{ display:"flex", gap:8, alignItems:"center", marginTop:4 }}>
                      <span style={{ fontSize:10, color:"#AAA", letterSpacing:"0.08em",
                                      textTransform:"uppercase" }}>Title:</span>
                      <span style={{ color:"#C05050", textDecoration:"line-through" }}>{rose.title}</span>
                      <span style={{ color:"#AAA" }}>→</span>
                      <span style={{ color:"#5A9A5A", fontWeight:600 }}>{vote.proposed.title}</span>
                    </div>
                  )}
                </div>
              ) : null;
            })()}

            {/* ── Vote buttons ── */}
            {hasVoted ? (
              <div style={{ textAlign:"center", padding:"14px 0", color:"#B0A090",
                             fontStyle:"italic", fontSize:14,
                             fontFamily:"'Crimson Text',Georgia,serif" }}>
                You have voted · results will apply when the timer ends
              </div>
            ) : (
              <div style={{ display:"flex", gap:10 }}>
                <button onClick={() => onCastVote("yes")}
                  style={{ flex:1, padding:"13px 0", borderRadius:10, border:"2px solid #5A9A5A",
                           background:"rgba(90,154,90,0.08)", cursor:"pointer",
                           fontFamily:"'Crimson Text',Georgia,serif", fontSize:17,
                           color:"#3A7A3A", fontWeight:600, letterSpacing:"0.04em" }}>
                  ✓ Yes
                </button>
                <button onClick={() => onCastVote("no")}
                  style={{ flex:1, padding:"13px 0", borderRadius:10, border:"2px solid #C05050",
                           background:"rgba(192,80,80,0.08)", cursor:"pointer",
                           fontFamily:"'Crimson Text',Georgia,serif", fontSize:17,
                           color:"#A03030", fontWeight:600, letterSpacing:"0.04em" }}>
                  ✗ No
                </button>
              </div>
            )}
          </>)}
        </>)}

      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ROOT
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// RANDOM ROSE GENERATOR
// ─────────────────────────────────────────────────────────────────────────────
const RANDOM_SUBJECTS = [
  "The Grieving Body","A Night Without Sleep","The Child Left Behind","Becoming Yourself",
  "When Trust Breaks","The Edge of Rage","Quiet Dissolution","The Weight of Care",
  "Inherited Silence","Falling Into Love","The Space Between","Controlled Collapse",
  "Unspoken Need","After the Storm","The Hungry Wound","Surface Tension",
  "What Remains","Before the Break","The Soft Uprising","Borrowed Calm",
  "Fractured Loyalty","The Tender Fury","After Betrayal","First Breath",
  "The Long Departure","Sacred Rage","Dissolving Edges","Held Too Tight",
  "The Unnamed Dread","Coming Undone","A Quiet Reclaiming","Depths of Wonder",
  "The Burning Threshold","Soft Resistance","The Mirror Cracks","Tender Exposure",
  "The Final Exhale","Ancestral Weight","Emerging Stillness","The Open Wound",
];

const RANDOM_TAGS_POOL = [
  ["grief","healing"],["shadow","depth"],["rage","power"],["love","loss"],
  ["clinical","fear"],["joy","light"],["transition","liminal"],["identity","self"],
  ["trauma","recovery"],["spiritual","transcendence"],["relational","attachment"],
  ["archetypal","myth"],["body","somatic"],["childhood","memory"],
  ["philosophy","mind"],["social","mask"],["creativity","flow"],["paradox","duality"],
];

const ALL_WORDS = Object.keys(WORD_HUE);

function generateRandomRose() {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const pickN = (arr, n) => {
    const shuffled = [...arr].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, n);
  };

  // Pick 8 words — bias toward coherent emotional clusters by picking a seed word
  // then filling remaining slots from the full pool
  const seedWord = pick(ALL_WORDS);
  const seedHue  = WORD_HUE[seedWord];
  // Find words with similar hue (within ±60°) for thematic coherence
  const nearby = ALL_WORDS.filter(w => {
    const diff = Math.abs(WORD_HUE[w] - seedHue);
    return Math.min(diff, 360 - diff) < 65 && w !== seedWord;
  });
  // Mix: 4-5 from nearby cluster + rest from full pool
  const clusterCount = 4 + Math.floor(Math.random() * 2);
  const clusterWords = pickN(nearby.length >= clusterCount ? nearby : ALL_WORDS, clusterCount);
  const remaining    = pickN(ALL_WORDS.filter(w => !clusterWords.includes(w) && w !== seedWord), 8 - clusterCount - 1);
  const wordPool     = [seedWord, ...clusterWords, ...remaining].slice(0, 8);

  // Capitalise first letter
  const segments = wordPool.map(w => w.charAt(0).toUpperCase() + w.slice(1));

  return {
    id:       Date.now(),
    title:    pick(RANDOM_SUBJECTS),
    segments,
    tags:     pick(RANDOM_TAGS_POOL),
    colorConfig: null,
  };
}

const VOTE_DURATION = 24 * 60 * 60 * 1000; // 24 hours
const ROSES_KEY     = "roses-v1";             // shared storage key

export default function RoseAtlas() {
  const [roses,     setRoses]     = useState([]);
  const [loaded,    setLoaded]    = useState(false); // false until shared storage responds
  const [query,     setQuery]     = useState("");
  const [activeTag, setActiveTag] = useState(null);
  const [selected,  setSelected]  = useState(null);
  const [creating,  setCreating]  = useState(false);
  const [votes,     setVotes]     = useState({});
  const [userId,    setUserId]    = useState(null);

  // ── User ID — personal storage, stable across sessions ───────────────────
  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("userId");
        if (res?.value) { setUserId(res.value); return; }
      } catch(_) {}
      const id = "u_" + Math.random().toString(36).slice(2, 10);
      try { await storage.set("userId", id); } catch(_) {}
      setUserId(id);
    })();
  }, []);

  // ── Persist roses to shared storage ──────────────────────────────────────
  // All mutations go through saveRoses so every change is immediately durable
  // and visible to every connected user on their next poll.
  const saveRoses = useCallback(async (nextRoses) => {
    setRoses(nextRoses);
    try {
      await storage.set(ROSES_KEY, JSON.stringify(nextRoses), true);
    } catch(_) {}
  }, []);

  // ── Load roses + votes from shared storage ────────────────────────────────
  const loadAll = useCallback(async () => {
    // ── Roses ──
    let rosesLoaded = false;
    try {
      const res = await storage.get(ROSES_KEY, true);
      if (res?.value) {
        const stored = JSON.parse(res.value);
        if (Array.isArray(stored) && stored.length > 0) {
          setRoses(stored);
          setLoaded(true);
          rosesLoaded = true;
        }
      }
    } catch(_) {}
    if (!rosesLoaded) {
      // Nothing saved yet — seed with defaults (first ever run only)
      try {
        await storage.set(ROSES_KEY, JSON.stringify(DEFAULT_ROSES), true);
      } catch(_) {}
      setRoses(DEFAULT_ROSES);
      setLoaded(true);
    }

    // ── Votes ──
    try {
      const keys = await storage.list("vote:", true);
      const now  = Date.now();
      const live = {};
      const expired = [];
      for (const key of (keys?.keys || [])) {
        try {
          const res = await storage.get(key, true);
          if (!res?.value) continue;
          const v = JSON.parse(res.value);
          if (v.expiresAt > now) live[v.roseId] = v;
          else expired.push(v);
        } catch(_) {}
      }
      // Apply expired votes where yes > no, persist the result
      for (const v of expired) {
        if (v.yes > v.no) {
          setRoses(prev => {
            const next = prev.map(r => r.id === v.roseId ? { ...r, ...v.proposed } : r);
            storage.set(ROSES_KEY, JSON.stringify(next), true).catch(()=>{});
            return next;
          });
        }
        try { await storage.delete(`vote:${v.roseId}`, true); } catch(_) {}
      }
      setVotes(live);
    } catch(_) {}
  }, []); // eslint-disable-line

  // Mount + poll every 30s
  useEffect(() => {
    loadAll();
    const id = setInterval(loadAll, 30000);
    return () => clearInterval(id);
  }, [loadAll]);

  // ── Propose a vote ────────────────────────────────────────────────────────
  const handleProposeVote = useCallback(async (roseId, proposed) => {
    const v = { roseId, proposed, yes:0, no:0,
                expiresAt: Date.now() + VOTE_DURATION, voters:[] };
    try { await storage.set(`vote:${roseId}`, JSON.stringify(v), true); } catch(_) {}
    setVotes(prev => ({ ...prev, [roseId]: v }));
  }, []);

  // ── Cast a vote ───────────────────────────────────────────────────────────
  const handleCastVote = useCallback(async (roseId, choice) => {
    if (!userId) return;
    setVotes(prev => {
      const v = prev[roseId];
      if (!v || v.voters.includes(userId)) return prev;
      const updated = {
        ...v,
        yes:    choice === "yes" ? v.yes + 1 : v.yes,
        no:     choice === "no"  ? v.no  + 1 : v.no,
        voters: [...v.voters, userId],
      };
      storage.set(`vote:${roseId}`, JSON.stringify(updated), true).catch(()=>{});
      return { ...prev, [roseId]: updated };
    });
  }, [userId]);

  const allTags = useMemo(() => {
    const s = new Set();
    roses.forEach(r => (r.tags||[]).forEach(t => s.add(t)));
    return [...s].sort();
  }, [roses]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return roses.filter(r => {
      const mq = !q
        || r.title.toLowerCase().includes(q)
        || (r.tags||[]).some(t=>t.toLowerCase().includes(q))
        || (r.segments||[]).some(s=>s.toLowerCase().includes(q));
      return mq && (!activeTag || (r.tags||[]).includes(activeTag));
    });
  }, [roses, query, activeTag]);

  // handleSave writes through to shared storage via saveRoses
  const handleSave = useCallback(upd => {
    setRoses(prev => {
      const exists = prev.find(r => r.id === upd.id);
      const next   = exists
        ? prev.map(r => r.id === upd.id ? upd : r)
        : [...prev, { ...upd, id: Date.now() }];
      storage.set(ROSES_KEY, JSON.stringify(next), true).catch(()=>{});
      return next;
    });
  }, []);

  const handleRandomRose = useCallback(() => {
    const rose = generateRandomRose();
    setRoses(prev => {
      const next = [...prev, rose];
      storage.set(ROSES_KEY, JSON.stringify(next), true).catch(()=>{});
      return next;
    });
    setSelected(rose);
  }, []);

  // Inject all meta tags needed for iOS PWA fullscreen standalone mode.
  useEffect(() => {
    const setMeta = (name, content) => {
      let el = document.querySelector(`meta[name="${name}"]`);
      if (!el) { el = document.createElement('meta'); el.name = name; document.head.appendChild(el); }
      el.content = content;
    };
    setMeta('viewport',                          'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
    setMeta('apple-mobile-web-app-capable',      'yes');
    setMeta('mobile-web-app-capable',            'yes');
    setMeta('apple-mobile-web-app-status-bar-style', 'black-translucent');
    setMeta('apple-mobile-web-app-title',        'Atlas');
    setMeta('theme-color',                       '#FAF7F0');
  }, []);

  // Loading gate — show a spinner until shared storage has responded
  if (!loaded) return (
    <div style={{ height:"100dvh", display:"flex", flexDirection:"column",
                  alignItems:"center", justifyContent:"center",
                  background:"#FAF7F0", fontFamily:"'Crimson Text',Georgia,serif" }}>
      <div style={{ fontSize:48, opacity:0.18, marginBottom:16 }}>◎</div>
      <p style={{ fontSize:13, color:"#B0A090", fontStyle:"italic",
                  letterSpacing:"0.08em" }}>Loading atlas…</p>
    </div>
  );

  return (
    <div style={{
      height: "100dvh",
      display: "flex",
      flexDirection: "column",
      background: "#FAF7F0",
      fontFamily: "'Crimson Text',Georgia,serif",
      overflow: "hidden",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Crimson+Text:ital,wght@0,400;0,600;1,400;1,600&display=swap');
        *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
        @keyframes slideUp {
          from { transform:translateY(26px) scale(0.96); opacity:0 }
          to   { transform:translateY(0) scale(1); opacity:1 }
        }
        ::-webkit-scrollbar { width:4px }
        ::-webkit-scrollbar-thumb { background:rgba(0,0,0,0.12); border-radius:2px }
        input:focus { box-shadow:0 0 0 2px rgba(80,58,34,0.18)!important; outline:none; }
      `}</style>

      {/* ── Header ── */}
      <header style={{
        padding:"13px 20px", flexShrink:0,
        borderBottom:"1px solid rgba(0,0,0,0.07)",
        display:"flex", alignItems:"center", justifyContent:"space-between",
        background:"rgba(250,247,240,0.96)", backdropFilter:"blur(12px)", zIndex:100,
      }}>
        <div>
          <h1 style={{ fontSize:19, fontWeight:600, fontStyle:"italic", color:"#2A2018" }}>
            Roses of Leary
          </h1>
          <p style={{ fontSize:10, color:"#B0A090", letterSpacing:"0.1em", textTransform:"uppercase", marginTop:1 }}>
            Psychological Atlas · {roses.length} diagrams
          </p>
        </div>
        <div style={{ display:"flex", gap:8, alignItems:"center" }}>
          <button
            onClick={handleRandomRose}
            title="Generate random rose"
            style={{ width:36, height:36, borderRadius:8,
                     border:"1px solid rgba(42,32,24,0.2)",
                     background:"transparent", color:"#5A4A38",
                     cursor:"pointer", fontSize:18, display:"flex",
                     alignItems:"center", justifyContent:"center",
                     lineHeight:1 }}>
            ⇄
          </button>
          <button
            onClick={() => setCreating(true)}
            style={{ padding:"8px 16px", borderRadius:8, border:"1px solid rgba(42,32,24,0.2)",
                     background:"#2A2018", color:"#FAF7F0", cursor:"pointer",
                     fontSize:13, letterSpacing:"0.05em" }}>
            + New Rose
          </button>
        </div>
      </header>

      {/* ── Tag bar — capped to viewport width so it never stretches the page ── */}
      <div style={{
        padding:"7px 20px", flexShrink:0,
        borderBottom:"1px solid rgba(0,0,0,0.05)",
        display:"flex", gap:5, overflowX:"auto",
        width:"100%", maxWidth:"100vw", boxSizing:"border-box",
        background:"rgba(250,247,240,0.88)", scrollbarWidth:"none",
        WebkitOverflowScrolling:"touch",
      }}>
        {["All", ...allTags].map(tag => {
          const on = tag === "All" ? !activeTag : activeTag === tag;
          return (
            <button key={tag}
              onClick={() => setActiveTag(tag === "All" ? null : (activeTag === tag ? null : tag))}
              style={{
                padding:"3px 12px", borderRadius:20, border:"1px solid",
                borderColor: on ? "#2A2018" : "rgba(0,0,0,0.1)",
                background: on ? "#2A2018" : "transparent",
                color: on ? "#FAF7F0" : "#7A6858",
                cursor:"pointer", fontSize:11, whiteSpace:"nowrap",
                letterSpacing:"0.04em", transition:"all 0.13s", flexShrink:0,
              }}>
              {tag}
            </button>
          );
        })}
      </div>

      {/* ── Field ── */}
      <div style={{ flex:1, position:"relative", overflow:"hidden" }}>
        {filtered.length > 0
          ? <HexField roses={filtered} onSelectRose={setSelected} query={query} votes={votes}/>
          : (
            <div style={{ display:"flex", flexDirection:"column", alignItems:"center",
                          justifyContent:"center", height:"100%", color:"#B0A090", gap:10 }}>
              <div style={{ fontSize:48, opacity:0.2 }}>◎</div>
              <p style={{ fontSize:15, fontStyle:"italic" }}>No roses found</p>
            </div>
          )
        }
      </div>

      {/* ── Search bar + hint — fixed to viewport, always truly centred ── */}
      <div style={{ position:"fixed", bottom:24, left:0, right:0,
                    display:"flex", flexDirection:"column", alignItems:"center",
                    gap:6, zIndex:200, pointerEvents:"none" }}>
        <p style={{
          fontSize:9, color:"rgba(0,0,0,0.18)", letterSpacing:"0.12em",
          textTransform:"uppercase", pointerEvents:"none", whiteSpace:"nowrap",
        }}>
          Drag to explore · Tap to open
        </p>
        <div style={{ pointerEvents:"auto",
          background:"rgba(250,247,240,0.97)", backdropFilter:"blur(18px)",
          borderRadius:40, padding:"10px 18px",
          border:"1px solid rgba(175,162,142,0.4)",
          boxShadow:"0 8px 30px rgba(0,0,0,0.12), inset 0 1px 0 rgba(255,255,255,0.8)",
          display:"flex", alignItems:"center", gap:9,
          width:"min(340px,90vw)",
        }}>
          <span style={{ color:"#B0A090", fontSize:17, flexShrink:0 }}>⌕</span>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search titles, tags, segment words…"
            style={{ flex:1, border:"none", background:"transparent", fontSize:14,
                     color:"#2A2018", outline:"none" }}
          />
          {query && (
            <button onClick={() => setQuery("")}
              style={{ background:"none", border:"none", cursor:"pointer",
                       color:"#B0A090", fontSize:14 }}>
              ✕
            </button>
          )}
        </div>
      </div>

      {selected && (
        <RoseModal
          rose={selected}
          onClose={() => setSelected(null)}
          onSave={handleSave}
          vote={votes[selected.id] || null}
          userId={userId}
          onProposeVote={proposed => handleProposeVote(selected.id, proposed)}
          onCastVote={choice => handleCastVote(selected.id, choice)}
        />
      )}
      {creating && (
        <RoseModal
          rose={{ segments:Array(8).fill(""), tags:[], title:"", id:Date.now() }}
          isNew
          onClose={() => setCreating(false)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
