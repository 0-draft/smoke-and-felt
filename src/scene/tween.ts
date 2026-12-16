/**
 * The smallest tween runner that does the job: every animation is a promise, so
 * the table can `await` a deal card by card. Ticked from the render loop.
 */

type Job = {
  start: number;
  duration: number;
  step: (t: number) => void;
  ease: (t: number) => number;
  done: () => void;
};

const jobs = new Set<Job>();
let now = 0;
/** Multiplies every duration. Set to 0 by reduced-motion. */
export let speed = 1;
export const setSpeed = (s: number) => {
  speed = s;
};

export const ease = {
  linear: (t: number) => t,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t: number) => {
    const c1 = 1.4;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
};

export function animate(
  duration: number,
  step: (t: number) => void,
  easing: (t: number) => number = ease.outCubic,
): Promise<void> {
  const d = duration * speed;
  if (d <= 0) {
    step(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    jobs.add({ start: now, duration: d, step, ease: easing, done: resolve });
  });
}

export const wait = (ms: number) => animate(ms, () => {}, ease.linear);

export function tick(time: number): void {
  now = time;
  for (const job of jobs) {
    const raw = Math.min((time - job.start) / job.duration, 1);
    job.step(job.ease(raw));
    if (raw >= 1) {
      jobs.delete(job);
      job.done();
    }
  }
}
