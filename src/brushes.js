import gsap from 'gsap';
import strokeFontData from './assets/bebas-strokes.json';

export const BRUSH_SPECS = [
  { id: 0, name: 'burgundy', color: '#790B13', highlight: '#A6242D', shade: '#4D050A' },
  { id: 1, name: 'dusty-rose', color: '#BA6D72', highlight: '#D58E93', shade: '#8A474B' },
  { id: 2, name: 'tan', color: '#C79C6E', highlight: '#DFBA91', shade: '#966F45' },
  { id: 3, name: 'dark-ink', color: '#2B1416', highlight: '#522C2F', shade: '#17090A' },
  { id: 4, name: 'burgundy-alt', color: '#790B13', highlight: '#A6242D', shade: '#4D050A' },
];

const ZERO_CLIP = 'polygon(0% 0%, 0% 0%, 0% 100%, 0% 100%)';
const SVG_NS = 'http://www.w3.org/2000/svg';
let uidCounter = 1;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/**
 * Generates an SVG paint brush with wooden handle, metal ferrule, and colored bristles.
 * The bristle tip sits at (24, 92) inside viewBox 0 0 48 96, matching transform-origin (22px, 84px).
 */
export function createBrushSvg(spec, uidSuffix = '') {
  const gradId = `wood-${spec.id}-${uidSuffix}`;
  const ferruleId = `ferrule-${spec.id}-${uidSuffix}`;
  const bristleId = `bristle-${spec.id}-${uidSuffix}`;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 96');
  svg.setAttribute('width', '44');
  svg.setAttribute('height', '88');
  svg.setAttribute('aria-hidden', 'true');

  svg.innerHTML = `
    <defs>
      <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#6B371B" />
        <stop offset="38%" stop-color="#B06B41" />
        <stop offset="72%" stop-color="#8A4B27" />
        <stop offset="100%" stop-color="#582B13" />
      </linearGradient>
      <linearGradient id="${ferruleId}" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#9A9288" />
        <stop offset="35%" stop-color="#F1ECE4" />
        <stop offset="70%" stop-color="#B9B0A6" />
        <stop offset="100%" stop-color="#7B736B" />
      </linearGradient>
      <linearGradient id="${bristleId}" x1="15%" y1="0%" x2="85%" y2="100%">
        <stop offset="0%" stop-color="${spec.highlight}" />
        <stop offset="52%" stop-color="${spec.color}" />
        <stop offset="100%" stop-color="${spec.shade}" />
      </linearGradient>
    </defs>

    <path
      d="M21 5 C21 2, 27 2, 27 5 L29.5 47 L18.5 47 Z"
      fill="url(#${gradId})"
      stroke="rgba(43,20,22,0.28)"
      stroke-width="0.7"
    />
    <path d="M22.5 8 L21.8 45" stroke="rgba(255,240,220,0.34)" stroke-width="1" stroke-linecap="round" />

    <path
      d="M17.5 47 L30.5 47 L31.2 62.5 L16.8 62.5 Z"
      fill="url(#${ferruleId})"
      stroke="rgba(43,20,22,0.35)"
      stroke-width="0.75"
    />
    <line x1="17.3" y1="52" x2="30.7" y2="52" stroke="rgba(43,20,22,0.3)" stroke-width="0.9" />
    <line x1="17.1" y1="57.5" x2="30.9" y2="57.5" stroke="rgba(43,20,22,0.3)" stroke-width="0.9" />

    <path
      d="M16.8 62.5 C15.2 71, 16.2 79, 20.6 86.5 L24 92 L27.4 86.5 C31.8 79, 32.8 71, 31.2 62.5 Z"
      fill="url(#${bristleId})"
      stroke="rgba(255,240,220,0.24)"
      stroke-width="0.65"
      stroke-linejoin="round"
    />
    <path d="M20.5 64 C20 73, 21 80, 23 88" stroke="${spec.shade}" stroke-width="0.8" fill="none" opacity="0.55" />
    <path d="M27.5 64 C28 73, 27 80, 25 88" stroke="${spec.shade}" stroke-width="0.8" fill="none" opacity="0.55" />
    <path d="M22.8 66 C22.5 74, 23 81, 23.8 88.5" stroke="${spec.highlight}" stroke-width="1" fill="none" opacity="0.65" stroke-linecap="round" />
  `;
  return svg;
}

function buildRaggedClipPath(lineIndex, totalLines, lineProgress, seed) {
  if (lineIndex === 0 && lineProgress <= 0.001) {
    return ZERO_CLIP;
  }
  const bandH = 100 / totalLines;
  const yTop = lineIndex * bandH;
  const yBot = (lineIndex + 1) * bandH;
  const baseX = clamp(lineProgress * 100, 0, 100);
  const edgeAmp = lineProgress > 0.02 && lineProgress < 0.98 ? 1.8 : 0;

  const pts = ['0% 0%'];
  if (lineIndex > 0) {
    pts.push('100% 0%');
    pts.push(`100% ${yTop.toFixed(2)}%`);
  }

  const steps = 6;
  for (let s = 0; s <= steps; s++) {
    const frac = s / steps;
    const y = yTop + frac * bandH;
    const jitter = edgeAmp * Math.sin(seed * 11.3 + s * 2.55 + lineProgress * 26);
    const x = clamp(baseX + jitter, 0, 100);
    pts.push(`${x.toFixed(2)}% ${y.toFixed(2)}%`);
  }

  pts.push(`0% ${yBot.toFixed(2)}%`);
  return `polygon(${pts.join(', ')})`;
}

function updateCounters(el, progress) {
  const counters = el.querySelectorAll('[data-count-to]');
  counters.forEach((node) => {
    const from = Number(node.getAttribute('data-count-from') ?? 0);
    const to = Number(node.getAttribute('data-count-to'));
    const suffix = node.getAttribute('data-count-suffix') || '';
    const pad = Number(node.getAttribute('data-count-pad') || 0);
    const val = Math.round(lerp(from, to, clamp(progress, 0, 1)));
    let str = String(val);
    if (pad > 0) str = str.padStart(pad, '0');
    node.textContent = `${str}${suffix}`;
  });
}

export function resetCounters(root = document) {
  root.querySelectorAll('[data-count-to]').forEach((node) => {
    const from = Number(node.getAttribute('data-count-from') ?? 0);
    const suffix = node.getAttribute('data-count-suffix') || '';
    const pad = Number(node.getAttribute('data-count-pad') || 0);
    let str = String(from);
    if (pad > 0) str = str.padStart(pad, '0');
    node.textContent = `${str}${suffix}`;
  });
}

/**
 * Computes cumulative arc-lengths along a polyline and provides O(N) point sampling.
 */
function buildPolylineData(pts) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
  return { pts, cum, len: Math.max(1, total), d };
}

function samplePolyline(poly, u) {
  const target = clamp(u, 0, 1) * poly.len;
  const { pts, cum } = poly;
  for (let i = 1; i < pts.length; i++) {
    if (target <= cum[i] || i === pts.length - 1) {
      const segLen = Math.max(0.0001, cum[i] - cum[i - 1]);
      const localT = clamp((target - cum[i - 1]) / segLen, 0, 1);
      return [
        lerp(pts[i - 1][0], pts[i][0], localT),
        lerp(pts[i - 1][1], pts[i][1], localT),
      ];
    }
  }
  return pts[0];
}

/**
 * Measures each real character inside a transparent heading (supporting centered,
 * 2-line, and rotated card headings) and creates an overlaid SVG where every letter
 * has a wet turbulence stroke mask plus a clean vector fill that fades in on top.
 */
function prepareLetterOverlay(headingEl) {
  headingEl.querySelectorAll('.heading-paint-svg').forEach((old) => old.remove());

  // Temporarily neutralize ancestor rotation (e.g. .built-card 1.5deg) during Range box measurement
  const rotatedAncestors = [];
  let cur = headingEl.parentElement;
  while (cur && cur !== document.body) {
    const tr = getComputedStyle(cur).transform;
    if (tr && tr !== 'none') {
      rotatedAncestors.push({ el: cur, prev: cur.style.transform });
      cur.style.transform = 'none';
    }
    cur = cur.parentElement;
  }

  const headingRect = headingEl.getBoundingClientRect();
  const cs = getComputedStyle(headingEl);
  const fontSize = parseFloat(cs.fontSize);
  const scale = fontSize / strokeFontData.unitsPerEm;

  // Walk all text nodes cleanly without breaking kerning or screen-reader text
  const walker = document.createTreeWalker(headingEl, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let tn;
  while ((tn = walker.nextNode())) {
    if (tn.nodeValue && /\S/.test(tn.nodeValue)) {
      textNodes.push(tn);
    }
  }

  // Pass 1: measure every character's exact box via Range
  const rawChars = [];
  const range = document.createRange();
  for (const node of textNodes) {
    const parentEl = node.parentElement;
    const inkColor = getComputedStyle(parentEl).getPropertyValue('--paint-ink').trim() || '#2B1416';
    const str = node.nodeValue;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (/\s/.test(ch)) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      rawChars.push({
        ch,
        upper: ch.toUpperCase(),
        node,
        index: i,
        parentEl,
        inkColor,
        rect,
        lineKey: Math.round(rect.top / 6),
      });
    }
  }

  // Pass 2: compute exact CSS baseline Y directly from each line's character content box
  // (Zero DOM mutation — never triggers line-wrapping shifts on inline text)
  const lineBaselines = new Map();
  for (const item of rawChars) {
    if (lineBaselines.has(item.lineKey)) continue;
    const heightRatio = item.rect.height / fontSize;
    const ascentFraction = heightRatio > 1.25 ? 950 / 1300 : 900 / 1200;
    lineBaselines.set(item.lineKey, item.rect.top + item.rect.height * ascentFraction);
  }

  // Restore any temporarily neutralized ancestor transform so SVG inherits exact transform
  for (const item of rotatedAncestors) {
    item.el.style.transform = item.prev;
  }

  const uid = uidCounter++;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'heading-paint-svg');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(SVG_NS, 'defs');
  const filterId = `wet-edge-${uid}`;
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', filterId);
  filter.setAttribute('x', '-25%');
  filter.setAttribute('y', '-25%');
  filter.setAttribute('width', '150%');
  filter.setAttribute('height', '150%');
  filter.innerHTML = `
    <feTurbulence type="fractalNoise" baseFrequency="0.042" numOctaves="2" seed="${uid * 7}" result="noise" />
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="20" xChannelSelector="R" yChannelSelector="G" />
  `;
  defs.appendChild(filter);
  svg.appendChild(defs);

  const letters = [];
  rawChars.forEach((item, idx) => {
    const glyph = strokeFontData.glyphs[item.upper];
    if (!glyph || !glyph.path) return;

    const localX = item.rect.left - headingRect.left;
    const baselineY = lineBaselines.get(item.lineKey) - headingRect.top;

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('transform', `translate(${localX.toFixed(2)}, ${baselineY.toFixed(2)}) scale(${scale.toFixed(5)})`);

    const maskId = `lmask-${uid}-${idx}`;
    const mask = document.createElementNS(SVG_NS, 'mask');
    mask.setAttribute('id', maskId);
    mask.setAttribute('maskUnits', 'userSpaceOnUse');
    mask.setAttribute('x', '-180');
    mask.setAttribute('y', '-1100');
    mask.setAttribute('width', String(glyph.advanceWidth + 360));
    mask.setAttribute('height', '1500');

    const wetGroup = document.createElementNS(SVG_NS, 'g');
    wetGroup.setAttribute('filter', `url(#${filterId})`);

    const strokes = glyph.strokes.map((pts) => {
      const poly = buildPolylineData(pts);
      const pEl = document.createElementNS(SVG_NS, 'path');
      pEl.setAttribute('d', poly.d);
      pEl.setAttribute('fill', 'none');
      pEl.setAttribute('stroke', 'white');
      pEl.setAttribute('stroke-width', '184');
      pEl.setAttribute('stroke-linecap', 'round');
      pEl.setAttribute('stroke-linejoin', 'round');
      pEl.setAttribute('stroke-dasharray', `${poly.len.toFixed(1)} ${(poly.len + 360).toFixed(1)}`);
      pEl.setAttribute('stroke-dashoffset', (poly.len + 360).toFixed(1));
      pEl.style.visibility = 'hidden';
      wetGroup.appendChild(pEl);
      return { ...poly, pathEl: pEl };
    });

    mask.appendChild(wetGroup);
    defs.appendChild(mask);

    const wetPath = document.createElementNS(SVG_NS, 'path');
    wetPath.setAttribute('d', glyph.path);
    wetPath.setAttribute('fill', item.inkColor);
    wetPath.setAttribute('mask', `url(#${maskId})`);

    const cleanPath = document.createElementNS(SVG_NS, 'path');
    cleanPath.setAttribute('d', glyph.path);
    cleanPath.setAttribute('fill', item.inkColor);
    cleanPath.setAttribute('opacity', '0');

    g.append(wetPath, cleanPath);
    svg.appendChild(g);

    letters.push({
      ch: item.upper,
      localX,
      localBaselineY: baselineY,
      scale,
      strokes,
      cleanPathEl: cleanPath,
      cleanTween: null,
    });
  });

  headingEl.appendChild(svg);
  return { svgEl: svg, letters };
}

export class PaintStudio {
  constructor({ totalLayers, onAllComplete }) {
    this.totalLayers = totalLayers;
    this.completedLayers = 0;
    this.onAllComplete = onAllComplete;
    this.isReduced = !document.documentElement.classList.contains('paint-mode');
    this.isDocked = false;
    this.disposed = false;

    this.stageEl = null;
    this.hudEl = null;
    this.hudBrushesEl = null;
    this.hudLayersEl = null;
    this.hudDots = [];

    this.brushes = [];
    this.activeJobs = [];
    this.dockTweens = [];
    this.letterTweens = [];
    this.paintedHeadings = new Set();
    this.brushChains = [Promise.resolve(), Promise.resolve(), Promise.resolve(), Promise.resolve(), Promise.resolve()];
    this.runToken = 0;

    if (!this.isReduced) {
      this.mountDom();
      this.bindTicker();
      this.bindResizeSync();
    }
  }

  bindResizeSync() {
    let rafId = 0;
    this._resizeHandler = () => {
      if (this.disposed || this.isReduced) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        this.resyncLetterOverlays();
      });
    };
    window.addEventListener('resize', this._resizeHandler, { passive: true });
  }

  resyncLetterOverlays() {
    if (this.isReduced || this.paintedHeadings.size === 0) return;

    const activeByHeading = new Map();
    for (const job of this.activeJobs) {
      if (job.kind === 'letters' && job.headingEl) {
        if (!activeByHeading.has(job.headingEl)) activeByHeading.set(job.headingEl, []);
        activeByHeading.get(job.headingEl).push(job);
      }
    }

    for (const headingEl of this.paintedHeadings) {
      const activeJobsForHeading = activeByHeading.get(headingEl);
      if (activeJobsForHeading && activeJobsForHeading.length > 0) {
        // Re-measure heading in place and preserve completed vs active vs pending letter states
        const { svgEl, letters } = prepareLetterOverlay(headingEl);
        const activeIndices = new Set();
        for (const job of activeJobsForHeading) {
          for (let i = 0; i < job.chunk.length; i++) {
            activeIndices.add(job.chunkOffset + i);
          }
        }
        letters.forEach((nl, globalIdx) => {
          if (!activeIndices.has(globalIdx)) {
            nl.strokes.forEach((s) => {
              s.pathEl.style.visibility = 'visible';
              s.pathEl.style.strokeDashoffset = '0';
            });
            nl.cleanPathEl.setAttribute('opacity', '1');
          }
        });
        for (const job of activeJobsForHeading) {
          const nextSlice = letters.slice(job.chunkOffset, job.chunkOffset + job.chunk.length);
          for (let li = 0; li < nextSlice.length; li++) {
            const nl = nextSlice[li];
            if (li < job.letterIdx) {
              nl.strokes.forEach((s) => {
                s.pathEl.style.visibility = 'visible';
                s.pathEl.style.strokeDashoffset = '0';
              });
              nl.cleanPathEl.setAttribute('opacity', '1');
            } else if (li === job.letterIdx) {
              for (let si = 0; si < job.strokeIdx && si < nl.strokes.length; si++) {
                nl.strokes[si].pathEl.style.visibility = 'visible';
                nl.strokes[si].pathEl.style.strokeDashoffset = '0';
              }
            }
          }
          job.svgEl = svgEl;
          job.chunk = nextSlice;
        }
      } else {
        // Completed heading: re-measure & reveal cleanly at new responsive size
        const { letters } = prepareLetterOverlay(headingEl);
        for (const l of letters) {
          for (const s of l.strokes) {
            s.pathEl.style.visibility = 'visible';
            s.pathEl.style.strokeDashoffset = '0';
          }
          l.cleanPathEl.setAttribute('opacity', '1');
        }
      }
    }
  }

  mountDom() {
    this.stageEl = document.createElement('div');
    this.stageEl.className = 'paint-stage';
    this.stageEl.setAttribute('aria-hidden', 'true');

    const startPositions = [
      { x: -60, y: 120 },
      { x: -60, y: 320 },
      { x: window.innerWidth + 60, y: 240 },
      { x: window.innerWidth * 0.5, y: -60 },
      { x: window.innerWidth + 60, y: 520 },
    ];

    this.brushes = BRUSH_SPECS.map((spec, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'paint-brush';
      wrap.dataset.brushId = String(spec.id);
      wrap.appendChild(createBrushSvg(spec, 'live'));
      this.stageEl.appendChild(wrap);

      const start = startPositions[idx];
      const brushObj = {
        id: spec.id,
        spec,
        el: wrap,
        x: start.x,
        y: start.y,
        vx: 0,
        angle: 22,
        scale: 1,
        opacity: 1,
        painting: false,
      };
      wrap.style.transform = `translate3d(${start.x}px, ${start.y}px, 0) rotate(22deg)`;
      return brushObj;
    });

    document.body.appendChild(this.stageEl);

    this.hudEl = document.createElement('aside');
    this.hudEl.className = 'paint-hud';
    this.hudEl.setAttribute('aria-live', 'polite');

    const dotsWrap = document.createElement('span');
    dotsWrap.className = 'paint-hud__dots';
    dotsWrap.setAttribute('aria-hidden', 'true');

    this.hudDots = BRUSH_SPECS.map((spec) => {
      const dot = document.createElement('span');
      dot.className = 'paint-hud__dot';
      dot.style.backgroundColor = spec.color;
      dotsWrap.appendChild(dot);
      return dot;
    });

    this.hudBrushesEl = document.createElement('span');
    this.hudLayersEl = document.createElement('span');
    const sep = document.createElement('span');
    sep.className = 'paint-hud__sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';

    this.hudEl.append(dotsWrap, this.hudBrushesEl, sep, this.hudLayersEl);
    document.body.appendChild(this.hudEl);
    this.updateHud();
  }

  updateHud() {
    if (!this.hudEl) return;
    const activeCount = this.brushes.filter((b) => b.painting).length;
    const label = activeCount === 1 ? '1 brush painting' : `${activeCount} brushes painting`;
    this.hudBrushesEl.textContent = label;
    this.hudLayersEl.textContent = `${this.completedLayers} / ${this.totalLayers} layers`;

    this.hudDots.forEach((dot, idx) => {
      dot.classList.toggle('is-active', Boolean(this.brushes[idx]?.painting));
    });
  }

  bindTicker() {
    this._tickHandler = () => {
      if (this.disposed || this.activeJobs.length === 0) return;
      const now = performance.now();

      // Phase 1: READ all DOM transforms / rects first
      const snapshots = this.activeJobs.map((job) => {
        if (job.kind === 'letters') {
          return { job, ctm: job.svgEl.getScreenCTM() };
        }
        return { job, rect: job.el.getBoundingClientRect() };
      });

      // Phase 2: WRITE stroke dashes, clip-paths, counters, and brush transforms
      const completed = [];
      for (const snap of snapshots) {
        const { job } = snap;
        if (job.kind === 'letters') {
          this.tickLetterJob(job, snap.ctm, now, completed);
        } else {
          this.tickBandJob(job, snap.rect, now, completed);
        }
      }

      if (completed.length > 0) {
        this.activeJobs = this.activeJobs.filter((j) => !completed.includes(j));
        for (const job of completed) {
          if (job.countsAsLayer) {
            this.completedLayers += 1;
          }
          job.resolve();
        }
        this.updateHud();

        if (this.completedLayers >= this.totalLayers && !this.isDocked) {
          this.isDocked = true;
          this.onAllComplete?.();
        }
      }
    };

    gsap.ticker.add(this._tickHandler);
  }

  tickBandJob(job, rect, now, completed) {
    const brush = job.brush;
    const elapsed = (now - job.startTime) / 1000;

    if (job.mode === 'fly') {
      const t = clamp(elapsed / job.flyDuration, 0, 1);
      const e = easeOutCubic(t);
      const targetX = rect.left;
      const targetY = rect.top + rect.height / (job.lines * 2);

      const nextX = lerp(job.fromX, targetX, e);
      const nextY = lerp(job.fromY, targetY, e);
      const dx = nextX - brush.x;
      brush.vx = lerp(brush.vx, dx, 0.35);
      brush.x = nextX;
      brush.y = nextY;
      brush.angle = 20 + clamp(brush.vx * 0.9, -22, 22);
      brush.el.style.transform = `translate3d(${brush.x.toFixed(1)}px, ${brush.y.toFixed(1)}px, 0) rotate(${brush.angle.toFixed(1)}deg) scale(${brush.scale})`;

      if (t >= 1) {
        job.mode = 'paint';
        job.startTime = now;
        job.lastNow = now;
        job.el.style.clipPath = ZERO_CLIP;
        job.el.style.visibility = 'visible';
        brush.painting = true;
        this.updateHud();
      }
      return;
    }

    const offscreenBoost = rect.bottom < -120 ? 2.4 : 1;
    job.progress = clamp(job.progress + (((now - job.lastNow) / 1000) * offscreenBoost) / job.paintDuration, 0, 1);
    job.lastNow = now;

    const totalProgress = job.progress;
    const K = job.lines;
    const bandProgressSpan = 1 / K;
    const rawLine = Math.min(K - 1, Math.floor(totalProgress * K));
    const localT = clamp((totalProgress - rawLine * bandProgressSpan) / bandProgressSpan, 0, 1);

    let linePaintT = localT;
    let tipXFrac = localT;
    let tipLineY = rawLine;

    if (K > 1 && rawLine < K - 1) {
      if (localT <= 0.86) {
        linePaintT = easeInOutQuad(localT / 0.86);
        tipXFrac = linePaintT;
      } else {
        linePaintT = 1;
        const retT = easeOutCubic((localT - 0.86) / 0.14);
        tipXFrac = lerp(1, 0, retT);
        tipLineY = lerp(rawLine, rawLine + 1, retT);
      }
    } else {
      linePaintT = easeInOutQuad(localT);
      tipXFrac = linePaintT;
    }

    job.el.style.clipPath = buildRaggedClipPath(rawLine, K, linePaintT, job.seed);
    updateCounters(job.el, totalProgress);

    const tipX = rect.left + tipXFrac * rect.width;
    const tipY = rect.top + ((tipLineY + 0.5) / K) * rect.height;
    const dx = tipX - brush.x;
    brush.vx = lerp(brush.vx, dx, 0.42);
    brush.x = tipX;
    brush.y = tipY;
    const wobble = Math.sin(totalProgress * Math.PI * 10) * 1.4;
    brush.angle = 20 + clamp(brush.vx * 1.15, -18, 22) + wobble;
    brush.el.style.transform = `translate3d(${brush.x.toFixed(1)}px, ${brush.y.toFixed(1)}px, 0) rotate(${brush.angle.toFixed(1)}deg) scale(${brush.scale})`;

    if (totalProgress >= 1) {
      job.el.style.clipPath = 'none';
      job.el.style.visibility = 'visible';
      updateCounters(job.el, 1);
      brush.painting = false;
      completed.push(job);
    }
  }

  tickLetterJob(job, ctm, now, completed) {
    const brush = job.brush;
    const letter = job.chunk[job.letterIdx];
    const stroke = letter.strokes[job.strokeIdx];

    function projectToViewport(gx, gy) {
      const sx = letter.localX + gx * letter.scale;
      const sy = letter.localBaselineY + gy * letter.scale;
      if (!ctm) return [sx, sy];
      return [ctm.a * sx + ctm.c * sy + ctm.e, ctm.b * sx + ctm.d * sy + ctm.f];
    }

    if (job.mode === 'fly') {
      const elapsed = (now - job.startTime) / 1000;
      const t = clamp(elapsed / job.flyDuration, 0, 1);
      const e = easeOutCubic(t);
      const [targetX, targetY] = projectToViewport(stroke.pts[0][0], stroke.pts[0][1]);

      const nextX = lerp(job.fromX, targetX, e);
      const nextY = lerp(job.fromY, targetY, e);
      const dx = nextX - brush.x;
      brush.vx = lerp(brush.vx, dx, 0.38);
      brush.x = nextX;
      brush.y = nextY;
      brush.angle = 20 + clamp(brush.vx * 1.0, -22, 22);
      brush.el.style.transform = `translate3d(${brush.x.toFixed(1)}px, ${brush.y.toFixed(1)}px, 0) rotate(${brush.angle.toFixed(1)}deg) scale(${brush.scale})`;

      if (t >= 1) {
        job.mode = 'stroke';
        job.strokeProgress = 0;
        job.lastNow = now;
        job.strokeDuration = clamp(stroke.len / job.strokeSpeed, 0.08, 0.28);
        stroke.pathEl.style.visibility = 'visible';
        if (!brush.painting) {
          brush.painting = true;
          this.updateHud();
        }
      }
      return;
    }

    // Pull stroke along polyline while growing stroke dash behind bristle tip
    const dt = (now - job.lastNow) / 1000;
    job.lastNow = now;
    job.strokeProgress = clamp(job.strokeProgress + dt / job.strokeDuration, 0, 1);
    const u = easeInOutQuad(job.strokeProgress);

    stroke.pathEl.style.strokeDashoffset = (stroke.len * (1 - u)).toFixed(1);
    const [gx, gy] = samplePolyline(stroke, u);
    const [tipX, tipY] = projectToViewport(gx, gy);

    const dx = tipX - brush.x;
    brush.vx = lerp(brush.vx, dx, 0.45);
    brush.x = tipX;
    brush.y = tipY;
    brush.angle = 20 + clamp(brush.vx * 1.25, -20, 22);
    brush.el.style.transform = `translate3d(${brush.x.toFixed(1)}px, ${brush.y.toFixed(1)}px, 0) rotate(${brush.angle.toFixed(1)}deg) scale(${brush.scale})`;

    if (job.strokeProgress >= 1) {
      stroke.pathEl.style.strokeDashoffset = '0';
      job.strokeIdx += 1;

      if (job.strokeIdx >= letter.strokes.length) {
        // Fade in clean crisp vector letter on top of wet masked strokes
        letter.cleanTween = gsap.to(letter.cleanPathEl, {
          opacity: 1,
          duration: 0.24,
          ease: 'power2.out',
        });
        this.letterTweens.push(letter.cleanTween);

        job.letterIdx += 1;
        job.strokeIdx = 0;

        if (job.letterIdx >= job.chunk.length) {
          brush.painting = false;
          completed.push(job);
          return;
        }
      }

      // Prepare quick fly to next stroke's start point
      const nextStroke = job.chunk[job.letterIdx].strokes[job.strokeIdx];
      const [nx, ny] = projectToViewport(nextStroke.pts[0][0], nextStroke.pts[0][1]);
      const dist = Math.hypot(nx - brush.x, ny - brush.y);
      job.mode = 'fly';
      job.startTime = now;
      job.fromX = brush.x;
      job.fromY = brush.y;
      job.flyDuration = clamp(dist / 2400, 0.06, 0.16);
    }
  }

  /**
   * Queues a rectangular/line-by-line band to be painted by a specific brush (0..4).
   */
  paintBand(el, { brushIndex = 0, lines = 1, duration = 0.55, countsAsLayer = true, delay = 0 } = {}) {
    const token = this.runToken;
    if (this.isReduced) {
      el.style.visibility = 'visible';
      el.style.clipPath = 'none';
      updateCounters(el, 1);
      return Promise.resolve();
    }

    const idx = ((brushIndex % this.brushes.length) + this.brushes.length) % this.brushes.length;
    const jobPromise = this.brushChains[idx].then(async () => {
      if (this.disposed || token !== this.runToken) return;
      if (delay > 0) {
        await new Promise((r) => setTimeout(r, delay * 1000));
      }
      if (this.disposed || token !== this.runToken) return;

      const brush = this.brushes[idx];
      const rect = el.getBoundingClientRect();
      const offscreen = rect.bottom < -120;
      const flyDur = offscreen ? 0.08 : clamp(Math.hypot(rect.left - brush.x, rect.top - brush.y) / 2400, 0.16, 0.34);

      return new Promise((resolve) => {
        const now = performance.now();
        this.activeJobs.push({
          kind: 'band',
          el,
          brush,
          mode: 'fly',
          lines: Math.max(1, Number(lines)),
          flyDuration: flyDur,
          paintDuration: Math.max(0.28, Number(duration)),
          startTime: now,
          lastNow: now,
          fromX: brush.x,
          fromY: brush.y,
          progress: 0,
          seed: idx * 3.7 + (el.dataset.paintBand?.length || 5),
          countsAsLayer,
          resolve,
        });
      });
    });

    this.brushChains[idx] = jobPromise.catch(() => {});
    return jobPromise;
  }

  /**
   * Paints a big Bebas Neue word / heading letter by letter using 1..4 brushes.
   */
  async paintLetters(headingEl, { brushIndices = [0], strokeSpeed = 2400, delay = 0, countsAsLayer = true } = {}) {
    const token = this.runToken;
    if (this.isReduced) {
      return Promise.resolve();
    }

    this.paintedHeadings.add(headingEl);
    const { svgEl, letters } = prepareLetterOverlay(headingEl);
    if (letters.length === 0) {
      if (countsAsLayer) this.markLayerComplete();
      return;
    }

    const activeIndices = brushIndices.length > 0 ? brushIndices : [0];
    const numBrushes = Math.min(activeIndices.length, letters.length);
    const chunks = [];
    const baseSize = Math.floor(letters.length / numBrushes);
    let rem = letters.length % numBrushes;
    let cursor = 0;

    for (let k = 0; k < numBrushes; k++) {
      const size = baseSize + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      const chunkOffset = cursor;
      const chunk = letters.slice(cursor, cursor + size).filter((l) => l.strokes.length > 0);
      cursor += size;
      if (chunk.length > 0) {
        chunks.push({ brushIdx: activeIndices[k], chunk, chunkOffset });
      }
    }

    const chunkPromises = chunks.map(({ brushIdx, chunk, chunkOffset }) => {
      const idx = ((brushIdx % this.brushes.length) + this.brushes.length) % this.brushes.length;
      const p = this.brushChains[idx].then(async () => {
        if (this.disposed || token !== this.runToken) return;
        if (delay > 0) {
          await new Promise((r) => setTimeout(r, delay * 1000));
        }
        if (this.disposed || token !== this.runToken) return;

        const brush = this.brushes[idx];
        const firstStroke = chunk[0].strokes[0];
        const m = svgEl.getScreenCTM();
        const sx = chunk[0].localX + firstStroke.pts[0][0] * chunk[0].scale;
        const sy = chunk[0].localBaselineY + firstStroke.pts[0][1] * chunk[0].scale;
        const tx = m ? m.a * sx + m.c * sy + m.e : sx;
        const ty = m ? m.b * sx + m.d * sy + m.f : sy;
        const flyDur = clamp(Math.hypot(tx - brush.x, ty - brush.y) / 2400, 0.12, 0.3);

        return new Promise((resolve) => {
          const now = performance.now();
          this.activeJobs.push({
            kind: 'letters',
            headingEl,
            svgEl,
            brush,
            chunk,
            chunkOffset,
            letterIdx: 0,
            strokeIdx: 0,
            mode: 'fly',
            flyDuration: flyDur,
            strokeSpeed,
            strokeDuration: 0.15,
            strokeProgress: 0,
            startTime: now,
            lastNow: now,
            fromX: brush.x,
            fromY: brush.y,
            countsAsLayer: false,
            resolve,
          });
        });
      });

      this.brushChains[idx] = p.catch(() => {});
      return p;
    });

    await Promise.all(chunkPromises);
    if (this.disposed || token !== this.runToken) return;
    if (countsAsLayer) {
      this.markLayerComplete();
    }
  }

  markLayerComplete() {
    if (this.isReduced) return;
    this.completedLayers += 1;
    this.updateHud();
    if (this.completedLayers >= this.totalLayers && !this.isDocked) {
      this.isDocked = true;
      this.onAllComplete?.();
    }
  }

  async dockAllBrushes(dockEl) {
    if (this.isReduced || !dockEl || !this.stageEl) return;
    const token = this.runToken;

    await new Promise((r) => setTimeout(r, 120));
    if (this.disposed || token !== this.runToken) return;

    this.stageEl.style.display = 'block';
    this.dockTweens = [];
    const animations = this.brushes.map((brush, idx) => {
      const state = {
        x: brush.x,
        y: brush.y,
        angle: brush.angle,
        scale: 1,
        opacity: 1,
      };
      const isPrimary = idx === 0;
      const targetScale = isPrimary ? 1 : 0.35;
      const targetOpacity = isPrimary ? 1 : 0;

      const tw = gsap.to(state, {
        x: () => {
          const r = dockEl.getBoundingClientRect();
          return r.left + 62;
        },
        y: () => {
          const r = dockEl.getBoundingClientRect();
          return r.bottom - 5;
        },
        angle: 42,
        scale: targetScale,
        opacity: targetOpacity,
        duration: 0.72,
        delay: idx * 0.04,
        ease: 'power3.inOut',
        onUpdate: () => {
          if (token !== this.runToken) return;
          brush.x = state.x;
          brush.y = state.y;
          brush.angle = state.angle;
          brush.el.style.opacity = String(state.opacity);
          brush.el.style.transform = `translate3d(${state.x.toFixed(1)}px, ${state.y.toFixed(1)}px, 0) rotate(${state.angle.toFixed(1)}deg) scale(${state.scale.toFixed(3)})`;
        },
      });
      this.dockTweens.push(tw);
      return tw;
    });

    await Promise.all(animations);
    if (this.disposed || token !== this.runToken) return;

    dockEl.innerHTML = '';
    const dockedBrush = document.createElement('div');
    dockedBrush.className = 'paint-brush paint-brush--docked';
    dockedBrush.appendChild(createBrushSvg(BRUSH_SPECS[0], 'docked'));
    dockEl.appendChild(dockedBrush);
    dockEl.classList.add('is-docked');

    this.stageEl.style.display = 'none';
    this.updateHud();
  }

  resetAll(dockEl) {
    if (this.isReduced) return;
    this.runToken += 1;
    this.dockTweens.forEach((tw) => tw.kill());
    this.dockTweens = [];
    this.letterTweens.forEach((tw) => tw.kill());
    this.letterTweens = [];
    document.querySelectorAll('[data-paint-print]').forEach((el) => gsap.killTweensOf(el));
    this.activeJobs.forEach((j) => j.resolve());
    this.activeJobs = [];
    this.brushChains = [Promise.resolve(), Promise.resolve(), Promise.resolve(), Promise.resolve(), Promise.resolve()];
    this.completedLayers = 0;
    this.isDocked = false;
    this.paintedHeadings.clear();

    if (dockEl) {
      dockEl.innerHTML = '';
      dockEl.classList.remove('is-docked');
    }

    if (this.stageEl) {
      this.stageEl.style.display = 'block';
    }

    document.querySelectorAll('.heading-paint-svg').forEach((svg) => svg.remove());
    document.querySelectorAll('.notebook-page__head.is-ruled').forEach((el) => el.classList.remove('is-ruled'));

    const startPositions = [
      { x: -60, y: 120 },
      { x: -60, y: 320 },
      { x: window.innerWidth + 60, y: 240 },
      { x: window.innerWidth * 0.5, y: -60 },
      { x: window.innerWidth + 60, y: 520 },
    ];

    this.brushes.forEach((b, idx) => {
      b.painting = false;
      b.x = startPositions[idx].x;
      b.y = startPositions[idx].y;
      b.vx = 0;
      b.angle = 22;
      b.scale = 1;
      b.opacity = 1;
      b.el.style.opacity = '1';
      b.el.style.transform = `translate3d(${b.x}px, ${b.y}px, 0) rotate(22deg)`;
    });

    document.querySelectorAll('[data-paint-band], [data-bg-strip], [data-paint-portrait]').forEach((el) => {
      el.style.visibility = 'hidden';
      el.style.clipPath = ZERO_CLIP;
    });

    document.querySelectorAll('[data-paint-print]').forEach((el) => {
      el.style.visibility = 'hidden';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-64px) rotate(-7deg) scale(0.95)';
    });

    resetCounters(document);
    this.updateHud();
  }
}
