// Sand on the wind: short streaks blown right to left, thickest near the ground, on a wind that gusts. Drawn on
// one canvas; the caller steps it once per frame and reads the wind speed back for the HUD.

interface Grain {
  x: number;
  y: number;
  /** 0 far and faint, 1 near and fast. */
  near: number;
  length: number;
  lift: number;
}

const DAY = "255 236 206";
const NIGHT = "214 214 240";

/** `ground` says where the dunes begin, in canvas pixels from the top: sand only blows below it. */
export const startSand = (
  canvas: HTMLCanvasElement,
  night: boolean,
  ground: () => number
) => {
  const context = canvas.getContext("2d");
  let color = night ? NIGHT : DAY;
  let width = 0;
  let height = 0;
  let grains: Grain[] = [];
  let clock = 0;

  const spawn = (anywhere: boolean): Grain => {
    const near = Math.random() ** 1.8;
    const top = ground();
    // Near grains blow low across the foreground; far ones skim the ridges by the horizon.
    const y =
      top +
      (height - top) * (0.04 + 0.96 * (0.25 * Math.random() + 0.75 * near));
    return {
      length: 10 + near * 46 + Math.random() * 14,
      lift: (Math.random() - 0.55) * 0.12,
      near,
      x: anywhere ? Math.random() * width : width + Math.random() * 120,
      y,
    };
  };

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = width < 640 ? 60 : 170;
    grains = Array.from({ length: count }, () => spawn(true));
  };
  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  resize();

  return {
    /** Advance and draw; returns the wind in knots. `lean` is the craft's pull, which drags the streaks a little. */
    step: (dt: number, lean: number) => {
      clock += dt;
      // Gusts: slow swell plus a quicker flutter, never below a steady breeze.
      const gust =
        0.62 +
        0.28 * Math.sin(clock * 0.31) +
        0.14 * Math.sin(clock * 1.7 + 1.3) +
        0.06 * Math.sin(clock * 4.1);
      const speed = 260 * gust;
      if (context === null) {
        return speed / 18;
      }
      context.clearRect(0, 0, width, height);
      context.lineCap = "round";
      for (const grain of grains) {
        const velocity = speed * (0.35 + grain.near * 0.9);
        grain.x -= velocity * dt;
        grain.y += (grain.lift + lean * 0.04) * velocity * dt;
        if (grain.x < -grain.length * 2 || grain.y > height) {
          Object.assign(grain, spawn(false));
        }
        // A grain is a bright head and a fading tail: two strokes, the tail longer and fainter.
        const alpha = (0.06 + grain.near * 0.3) * Math.min(1, gust + 0.25);
        const tail = grain.length * (0.55 + gust * 0.7);
        const rise = grain.lift * tail;
        context.lineWidth = 0.5 + grain.near * 0.9;
        context.strokeStyle = `rgb(${color} / ${(alpha * 0.45).toFixed(3)})`;
        context.beginPath();
        context.moveTo(grain.x + tail * 0.3, grain.y - rise * 0.3);
        context.lineTo(grain.x + tail, grain.y - rise);
        context.stroke();
        context.strokeStyle = `rgb(${color} / ${alpha.toFixed(3)})`;
        context.beginPath();
        context.moveTo(grain.x, grain.y);
        context.lineTo(grain.x + tail * 0.3, grain.y - rise * 0.3);
        context.stroke();
      }
      return speed / 18;
    },
    stop: () => sizes.disconnect(),
    theme: (isNight: boolean) => {
      color = isNight ? NIGHT : DAY;
    },
  };
};
