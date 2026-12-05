"use client";
// The hero: spice dust hangs over the page and condenses where the pointer reads, the way a store loads only
// while something reads it, then drifts home when the pointer leaves. A warm glow follows the pointer across
// the code sample. The dust is a canvas of diamond grains; it stops drawing while the hero is off screen or the
// tab is hidden, and draws one still frame for people who ask for less motion.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

interface Grain {
  x: number;
  y: number;
  /** Where it hangs when nothing reads it; drifts slowly. */
  hx: number;
  hy: number;
  readonly vx: number;
  readonly vy: number;
  readonly size: number;
  readonly color: string;
  readonly alpha: number;
  readonly phase: number;
}

// Rust, copper, sand and amber, with every twelfth grain the wordmark's blue.
const PALETTE = ["#8f3a17", "#c46432", "#e8a775", "#ffb066"] as const;
const BLUE = "#2f5bd3";
/** How far the pointer pulls, in CSS pixels. */
const REACH = 220;
/** How far the glow reaches past the code panel on each side (home.css `.hero-glow { inset: -140px }`). */
const GLOW_BLEED = 140;
const GLOW_DELAY_MS = 800;

const grains = (count: number, width: number, height: number): Grain[] =>
  Array.from({ length: count }, (_, index) => {
    const hx = Math.random() * width;
    const hy = Math.random() * height;
    return {
      alpha: 0.14 + Math.random() * 0.26,
      color: index % 12 === 0 ? BLUE : (PALETTE[index % 4] ?? BLUE),
      hx,
      hy,
      phase: Math.random() * Math.PI * 2,
      size: 1.2 + Math.random() * 2.1,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      x: hx,
      y: hy,
    };
  });

const diamond = (
  context: CanvasRenderingContext2D,
  { x, y, size, color }: Grain,
  alpha: number
) => {
  context.globalAlpha = alpha;
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x, y - size);
  context.lineTo(x + size, y);
  context.lineTo(x, y + size);
  context.lineTo(x - size, y);
  context.closePath();
  context.fill();
};

/** Moves one grain a frame: toward the pointer when it is near, home otherwise. Returns how bright to draw it. */
const step = (
  grain: Grain,
  pointer: { x: number; y: number } | null,
  width: number,
  height: number
) => {
  grain.hx = (grain.hx + grain.vx + width) % width;
  grain.hy = (grain.hy + grain.vy + height) % height;
  const distance =
    pointer === null
      ? Number.POSITIVE_INFINITY
      : Math.hypot(pointer.x - grain.x, pointer.y - grain.y);
  if (pointer !== null && distance < REACH && distance > 1) {
    const closeness = 1 - distance / REACH;
    grain.x += (pointer.x - grain.x) * closeness * 0.055;
    grain.y += (pointer.y - grain.y) * closeness * 0.055;
    return Math.min(0.85, grain.alpha + closeness * 0.55);
  }
  // Settle home: a little slower while the pointer is elsewhere in the hero than once it has left.
  const ease = pointer === null ? 0.04 : 0.03;
  grain.x += (grain.hx - grain.x) * ease;
  grain.y += (grain.hy - grain.y) * ease;
  return grain.alpha;
};

export const Hero = ({
  children,
  code,
}: {
  readonly children: ReactNode;
  readonly code: ReactNode;
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (
      section === null ||
      canvas === null ||
      context === null ||
      context === undefined
    ) {
      return;
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    let field: Grain[] = [];
    let pointer: { x: number; y: number } | null = null;
    let inView = true;
    let frame = 0;
    // The glow eases toward its target, in percent of its own box.
    const glow = { target: [50, 50], now: [50, 50] };

    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      for (const grain of field) {
        const alpha = still ? grain.alpha : step(grain, pointer, width, height);
        const shimmer = 0.85 + 0.15 * Math.sin(time * 0.002 + grain.phase);
        diamond(context, grain, alpha * shimmer);
      }
      glow.now = glow.now.map(
        (now, index) => now + ((glow.target[index] ?? 50) - now) * 0.12
      );
      glowRef.current?.style.setProperty("--gx", `${glow.now[0]?.toFixed(2)}%`);
      glowRef.current?.style.setProperty("--gy", `${glow.now[1]?.toFixed(2)}%`);
    };

    const tick = (time: number) => {
      if (inView && !document.hidden) {
        draw(time);
      }
      frame = requestAnimationFrame(tick);
    };

    const resize = () => {
      const rect = section.getBoundingClientRect();
      ({ width, height } = rect);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = width < 700 ? 65 : 130;
      if (field.length !== count) {
        field = grains(count, width, height);
      }
      if (still) {
        draw(0);
      }
    };

    const move = (event: PointerEvent) => {
      const rect = section.getBoundingClientRect();
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const panel = codeRef.current?.getBoundingClientRect();
      if (panel !== undefined) {
        glow.target = [
          ((event.clientX - panel.left + GLOW_BLEED) /
            (panel.width + GLOW_BLEED * 2)) *
            100,
          ((event.clientY - panel.top + GLOW_BLEED) /
            (panel.height + GLOW_BLEED * 2)) *
            100,
        ];
      }
    };
    const leave = () => {
      pointer = null;
      glow.target = [50, 50];
    };

    const sized = new ResizeObserver(resize);
    sized.observe(section);
    const seen = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? true;
    });
    seen.observe(section);
    section.addEventListener("pointermove", move);
    section.addEventListener("pointerleave", leave);
    const lit = window.setTimeout(
      () => glowRef.current?.classList.add("active"),
      GLOW_DELAY_MS
    );
    resize();
    if (!still) {
      frame = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(lit);
      sized.disconnect();
      seen.disconnect();
      section.removeEventListener("pointermove", move);
      section.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <section className="hero" ref={sectionRef}>
      <canvas aria-hidden="true" className="hero-dust-canvas" ref={canvasRef} />
      <div className="home-container hero-inner">
        {children}
        <div className="hero-code-wrap" ref={codeRef}>
          <div aria-hidden="true" className="hero-glow" ref={glowRef} />
          {code}
        </div>
      </div>
    </section>
  );
};
