import '@fontsource/bebas-neue/400.css';
import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/500.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import './style.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { PaintStudio, resetCounters } from './brushes.js';

gsap.registerPlugin(ScrollTrigger);

const isReducedMotion = !document.documentElement.classList.contains('paint-mode');

// Smooth scrolling (disabled cleanly when prefers-reduced-motion is active)
let lenis = null;
if (!isReducedMotion) {
  lenis = new Lenis({
    duration: 1.15,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
  });

  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
  });
  gsap.ticker.lagSmoothing(0);
}

// Smooth anchor navigation ("See projects")
document.querySelectorAll('[data-scroll-to]').forEach((trigger) => {
  trigger.addEventListener('click', (event) => {
    const targetSelector = trigger.getAttribute('data-scroll-to');
    if (!targetSelector) return;
    const targetEl = document.querySelector(targetSelector);
    if (!targetEl) return;
    event.preventDefault();
    if (lenis) {
      lenis.scrollTo(targetEl, { duration: 1.05 });
    } else {
      targetEl.scrollIntoView({ behavior: 'auto' });
    }
  });
});

// "From sketch. To live." interactive comparison slider
const compareFrame = document.getElementById('compare-frame');
const compareRange = document.getElementById('compare-range');
const sketchTag = compareFrame ? compareFrame.querySelector('.compare-tag--sketch') : null;
const liveTag = compareFrame ? compareFrame.querySelector('.compare-tag--live') : null;
let userMovedSlider = false;

function setSplit(percent) {
  if (!compareFrame || !compareRange) return;
  const clamped = Math.max(0, Math.min(100, Number(percent)));
  compareFrame.style.setProperty('--split', `${clamped}%`);
  compareRange.value = String(Math.round(clamped));
  if (sketchTag) sketchTag.style.opacity = clamped < 14 ? '0' : '1';
  if (liveTag) liveTag.style.opacity = clamped > 86 ? '0' : '1';
}

if (compareFrame && compareRange) {
  setSplit(50);

  compareRange.addEventListener('input', (event) => {
    userMovedSlider = true;
    setSplit(event.target.value);
  });

  document.querySelectorAll('[data-slider-snap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      userMovedSlider = true;
      const target = Number(btn.getAttribute('data-slider-snap'));
      if (isReducedMotion) {
        setSplit(target);
        return;
      }
      const current = parseFloat(compareFrame.style.getPropertyValue('--split')) || 50;
      const state = { val: current };
      gsap.to(state, {
        val: target,
        duration: 0.55,
        ease: 'power3.out',
        onUpdate: () => setSplit(state.val),
      });
    });
  });
}

// =========================================================
// PAINT STUDIO & LETTER-BY-LETTER CHOREOGRAPHY
// =========================================================
const brushDockEl = document.getElementById('brush-dock');

function computeTotalLayers() {
  const bands = document.querySelectorAll('[data-paint-band]').length;
  const letterHeadings = document.querySelectorAll('[data-paint-letters]').length;
  const prints = document.querySelectorAll('[data-paint-print]').length;
  const portraits = document.querySelectorAll('[data-paint-portrait]').length;
  const bgGroups = document.querySelectorAll('[data-paint-bg]').length;
  return bands + letterHeadings + prints + portraits + bgGroups;
}

const studio = new PaintStudio({
  totalLayers: computeTotalLayers(),
  onAllComplete: () => {
    studio.dockAllBrushes(brushDockEl);
  },
});

const startedSections = new Set();
let isReplaying = false;

function paintBandEl(el, opts = {}) {
  return studio.paintBand(el, {
    brushIndex: Number(el.dataset.brush ?? opts.brushIndex ?? 0),
    lines: Number(el.dataset.lines ?? opts.lines ?? 1),
    duration: Number(el.dataset.duration ?? opts.duration ?? 0.52),
    countsAsLayer: opts.countsAsLayer !== false,
    delay: opts.delay ?? 0,
  });
}

function paintLettersEl(el, opts = {}) {
  const brushes = (el.dataset.brushes || '0')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => !Number.isNaN(n));
  return studio.paintLetters(el, {
    brushIndices: brushes.length > 0 ? brushes : [0],
    strokeSpeed: Number(el.dataset.speed ?? opts.strokeSpeed ?? 2600),
    delay: opts.delay ?? 0,
    countsAsLayer: opts.countsAsLayer !== false,
  });
}

function buildHero() {
  if (startedSections.has('hero')) return;
  startedSections.add('hero');

  const runToken = studio.runToken;
  const giantWord = document.querySelector('[data-paint-letters="hero-word"]');
  const printWrap = document.querySelector('[data-paint-print="hero-print"]');
  const sketchPortrait = document.querySelector('[data-paint-portrait="sketch"]');
  const colorPortrait = document.querySelector('[data-paint-portrait="color"]');
  const roleEl = document.querySelector('[data-paint-band="hero-role"]');
  const nameEl = document.querySelector('[data-paint-letters="hero-name"]');
  const ctaEl = document.querySelector('[data-paint-band="hero-cta"]');
  const stat1 = document.querySelector('[data-paint-band="hero-stat-1"]');
  const stat2 = document.querySelector('[data-paint-band="hero-stat-2"]');
  const stat3 = document.querySelector('[data-paint-band="hero-stat-3"]');

  // 1. Giant PORTFOLIO word painted letter by letter using 2 burgundy brushes
  const wordDone = paintLettersEl(giantWord);

  // 2. Role, Name (letter-by-letter), CTA, and 3 stats
  paintBandEl(roleEl, { delay: 0.1 });
  const nameDone = paintLettersEl(nameEl, { delay: 0.14 });
  paintBandEl(ctaEl, { delay: 0.24 });
  paintBandEl(stat1, { delay: 0.18 });
  paintBandEl(stat2, { delay: 0.26 });
  paintBandEl(stat3, { delay: 0.34 });

  // 3. White print drops in -> pencil sketch brushed in -> colour brushed over it
  if (printWrap) {
    gsap.set(printWrap, { visibility: 'visible', y: -56, rotation: -6.5, scale: 0.96, opacity: 0 });
    gsap.to(printWrap, {
      y: 0,
      rotation: -2.6,
      scale: 1,
      opacity: 1,
      duration: 0.48,
      delay: 0.1,
      ease: 'back.out(1.3)',
      onComplete: async () => {
        if (studio.runToken !== runToken) return;
        studio.markLayerComplete();
        await nameDone;
        if (studio.runToken !== runToken) return;
        await studio.paintBand(sketchPortrait, {
          brushIndex: 3, // Dark ink brush draws the pencil sketch
          lines: 3,
          duration: 0.62,
        });
        if (studio.runToken !== runToken) return;
        await wordDone;
        if (studio.runToken !== runToken) return;
        // Burgundy brush paints color right over the sketch
        await studio.paintBand(colorPortrait, {
          brushIndex: 0,
          lines: 3,
          duration: 0.7,
        });
      },
    });
  }
}

async function buildProjects() {
  if (startedSections.has('projects')) return;
  startedSections.add('projects');

  const runToken = studio.runToken;
  const strips = [...document.querySelectorAll('#projects [data-bg-strip]')];

  // Burgundy section first gets its background brushed across simultaneously
  await Promise.all(
    strips.map((strip, idx) =>
      studio.paintBand(strip, {
        brushIndex: Number(strip.dataset.brush ?? idx),
        lines: 1,
        duration: 0.62,
        countsAsLayer: false,
        delay: idx * 0.06,
      })
    )
  );
  if (studio.runToken !== runToken) return;
  studio.markLayerComplete();

  const eyebrow = document.querySelector('[data-paint-band="proj-eyebrow"]');
  const title = document.querySelector('[data-paint-letters="proj-title"]');
  const cards = [...document.querySelectorAll('#projects .project-card')];

  paintBandEl(eyebrow);
  await paintLettersEl(title, { delay: 0.04 });
  if (studio.runToken !== runToken) return;
  cards.forEach((card, idx) => {
    paintBandEl(card, { delay: idx * 0.08 });
  });
}

function buildCraft() {
  if (startedSections.has('craft')) return;
  startedSections.add('craft');

  const runToken = studio.runToken;
  const eyebrow = document.querySelector('[data-paint-band="craft-eyebrow"]');
  const title = document.querySelector('[data-paint-letters="craft-title"]');
  const desc = document.querySelector('[data-paint-band="craft-desc"]');
  const controls = document.querySelector('[data-paint-band="craft-controls"]');
  const frame = document.querySelector('[data-paint-band="craft-frame"]');

  paintBandEl(eyebrow);
  paintLettersEl(title, { delay: 0.05 }).then(() => {
    if (studio.runToken !== runToken) return;
    paintBandEl(desc);
    paintBandEl(controls, { delay: 0.08 });
  });

  const framePromise = paintBandEl(frame, { delay: 0.14 });
  framePromise.then(() => {
    if (studio.runToken !== runToken || userMovedSlider) return;
    const state = { val: 26 };
    setSplit(26);
    gsap.to(state, {
      val: 50,
      duration: 0.72,
      ease: 'power3.out',
      onUpdate: () => {
        if (!userMovedSlider && studio.runToken === runToken) setSplit(state.val);
      },
    });
  });
}

async function buildJourney() {
  if (startedSections.has('journey')) return;
  startedSections.add('journey');

  const runToken = studio.runToken;
  const bg = document.querySelector('[data-paint-band="journey-bg"]');
  await paintBandEl(bg);
  if (studio.runToken !== runToken) return;

  const eyebrow = document.querySelector('[data-paint-band="journey-eyebrow"]');
  const title = document.querySelector('[data-paint-letters="journey-title"]');
  const note = document.querySelector('[data-paint-band="journey-note"]');
  const rows = [...document.querySelectorAll('#journey .notebook-row')];

  paintBandEl(eyebrow);
  paintBandEl(note, { delay: 0.06 });
  await paintLettersEl(title, { delay: 0.04 });
  if (studio.runToken !== runToken) return;
  document.querySelector('.notebook-page__head')?.classList.add('is-ruled');

  rows.forEach((row, idx) => {
    paintBandEl(row, { delay: idx * 0.08 });
  });
}

async function buildContact() {
  if (startedSections.has('contact')) return;
  startedSections.add('contact');

  const runToken = studio.runToken;
  const eyebrow = document.querySelector('[data-paint-band="contact-eyebrow"]');
  const title = document.querySelector('[data-paint-letters="contact-title"]');
  const rows = [...document.querySelectorAll('#contact .contact-row')];

  const builtCardBg = document.querySelector('[data-paint-band="built-card-bg"]');
  const builtEyebrow = document.querySelector('[data-paint-band="built-card-eyebrow"]');
  const builtTitle = document.querySelector('[data-paint-letters="built-card-title"]');
  const builtText = document.querySelector('[data-paint-band="built-card-text"]');
  const builtBtn = document.querySelector('[data-paint-band="built-card-btn"]');

  paintBandEl(eyebrow);
  paintLettersEl(title, { delay: 0.04 }).then(() => {
    if (studio.runToken !== runToken) return;
    rows.forEach((row, idx) => {
      paintBandEl(row, { delay: idx * 0.08 });
    });
  });

  // Paint Built live. card surface first, then its eyebrow, letter-drawn heading, text, and Back to top button
  await paintBandEl(builtCardBg, { delay: 0.14 });
  if (studio.runToken !== runToken) return;
  paintBandEl(builtEyebrow);
  await paintLettersEl(builtTitle, { delay: 0.04 });
  if (studio.runToken !== runToken) return;
  paintBandEl(builtText);
  paintBandEl(builtBtn, { delay: 0.06 });
}

const sectionTriggers = [
  { id: 'projects', el: document.getElementById('projects'), build: buildProjects },
  { id: 'craft', el: document.getElementById('craft'), build: buildCraft },
  { id: 'journey', el: document.getElementById('journey'), build: buildJourney },
  { id: 'contact', el: document.getElementById('contact'), build: buildContact },
];

function checkSectionsAt80Percent() {
  if (isReducedMotion || isReplaying) return;
  const threshold = window.innerHeight * 0.8;
  for (const section of sectionTriggers) {
    if (!section.el || startedSections.has(section.id)) continue;
    const rect = section.el.getBoundingClientRect();
    if (rect.top <= threshold) {
      section.build();
    }
  }
}

if (!isReducedMotion) {
  resetCounters(document);
  document.fonts.ready.then(() => {
    if (!isReplaying) {
      buildHero();
      checkSectionsAt80Percent();
    }
  });

  window.addEventListener('scroll', checkSectionsAt80Percent, { passive: true });
  window.addEventListener('resize', checkSectionsAt80Percent, { passive: true });
  if (lenis) {
    lenis.on('scroll', checkSectionsAt80Percent);
  }
}

// "Back to top" button inside "Built live." card replays the entire painted build
const replayBtn = document.getElementById('replay-btn');
if (replayBtn) {
  replayBtn.addEventListener('click', () => {
    if (isReducedMotion) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }

    isReplaying = true;
    startedSections.clear();
    studio.resetAll(brushDockEl);
    userMovedSlider = false;
    setSplit(50);

    if (lenis) {
      lenis.scrollTo(0, {
        duration: 0.95,
        onComplete: () => {
          isReplaying = false;
          buildHero();
          checkSectionsAt80Percent();
        },
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
      isReplaying = false;
      buildHero();
      checkSectionsAt80Percent();
    }
  });
}
