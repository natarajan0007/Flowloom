// Records the diagram's build and moving dots as a video, one frame at a time.
// It replays the same animations as the screen, so no second copy of the motion exists.
// Frames are drawn faster or slower than real time without changing the result.
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, WebMOutputFormat, getFirstEncodableVideoCodec } from 'mediabunny';
import { createMotion } from './motion.js';
import { C } from './render/svg.js';
import { linePath, tourPlan } from './tour.js';

const STEP_MS = 1600;
const FADE_MS = 350;
const FAINT = 0.14;

const FPS = 30;
const EDGE = 1920; // longest side of the video
const DOTS = { 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-dasharray': '2 24', fill: 'none' };

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

async function pickFormat(width, height) {
  if (typeof VideoEncoder === 'undefined') throw new Error('This browser cannot make video. Use Chrome, Edge or Safari.');
  const mp4 = await getFirstEncodableVideoCodec(['avc'], { width, height });
  if (mp4) return { codec: mp4, format: new Mp4OutputFormat(), ext: 'mp4', type: 'video/mp4' };
  const webm = await getFirstEncodableVideoCodec(['vp9', 'vp8'], { width, height });
  if (webm) return { codec: webm, format: new WebMOutputFormat(), ext: 'webm', type: 'video/webm' };
  throw new Error('This browser cannot encode video.');
}

// Fades between two steps and draws the new line.
function showStep({ all, steps }, t) {
  const i = Math.min(steps.length - 1, Math.floor(t / STEP_MS));
  const step = steps[i];
  const into = t - i * STEP_MS;
  const mix = Math.min(1, into / FADE_MS);
  const level = (s, node) => (!s || s.lit.includes(node) ? 1 : FAINT);
  for (const node of all) {
    const from = level(steps[i - 1], node);
    node.style.opacity = from + (level(step, node) - from) * mix;
  }
  const path = step.link && linePath(step.link);
  if (!path?.getTotalLength || path.getAttribute('stroke-dasharray')) return;
  const length = path.getTotalLength();
  const done = Math.min(1, into / 600);
  path.style.strokeDasharray = done < 1 ? `${length} ${length}` : '';
  path.style.strokeDashoffset = done < 1 ? length * (1 - done) : '';
}

// diagram: { markup, width, height } from the canvas export.
export async function toVideo(diagram, { kind, down, seconds, style: look = 'build', onProgress = () => {}, signal }) {
  const scale = Math.min(2, EDGE / diagram.width, EDGE / diagram.height);
  const width = even(diagram.width * scale);
  const height = even(diagram.height * scale);
  const { codec, format, ext, type } = await pickFormat(width, height);

  // Off screen, but rendered, so the animations can be measured.
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden';
  const svg = document.importNode(new DOMParser().parseFromString(diagram.markup, 'image/svg+xml').documentElement, true);
  host.append(svg);
  document.body.append(host);

  try {
    const plan = look === 'tour' ? tourPlan(host) : null;
    // A tour starts from the finished diagram, so only the dots are added.
    createMotion().play(host, kind, { replay: true, down, force: true });
    if (plan) host.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    // The app's style sheet also animates the dots, forever. Those are drawn by hand below.
    const animations = host.getAnimations({ subtree: true }).filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime));
    animations.forEach((a) => a.pause());
    const plain = new Map(animations.map((a) => [a.effect.target, a.effect.target.getAttribute('style')]));
    const dots = [...host.querySelectorAll('.flow')];
    for (const path of dots) for (const [key, value] of Object.entries({ ...DOTS, stroke: C.green })) path.setAttribute(key, value);
    const built = Math.max(0, ...animations.map((a) => a.effect.getComputedTiming().endTime));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);

    const output = new Output({ format, target: new BufferTarget() });
    const track = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH });
    output.addVideoTrack(track, { frameRate: FPS });
    await output.start();

    // Never cut the build short.
    const length = plan ? plan.steps.length * STEP_MS : Math.max(seconds * 1000, built + 1000);
    const frames = Math.ceil((length / 1000) * FPS);
    const image = new Image();
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) {
        await output.cancel();
        return null;
      }
      const t = (i / FPS) * 1000;
      for (const [node, style] of plain) style === null ? node.removeAttribute('style') : node.setAttribute('style', style);
      for (const a of animations) {
        if (t >= a.effect.getComputedTiming().endTime) continue;
        a.currentTime = t;
        a.commitStyles();
      }
      for (const path of dots) path.setAttribute('stroke-dashoffset', -52 * ((t / 1100) % 1));
      if (plan) showStep(plan, t);
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
      await image.decode();
      ctx.drawImage(image, 0, 0, width, height);
      await track.add(i / FPS, 1 / FPS);
      onProgress((i + 1) / frames);
    }
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type }), ext };
  } finally {
    host.remove();
  }
}
