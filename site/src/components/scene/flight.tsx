"use client";
// The hero's one script. It finds what the server drew and flies it: the craft drifts and banks toward the
// pointer, climbs away as the page scrolls, its shadow slides over the near ridge, the ridges part in parallax,
// sand streams across on a gusting wind, and the HUD reads it all back. It runs only while the hero is on
// screen and the tab is visible, and not at all for readers who asked for reduced motion.
import { useEffect, useRef } from "react";

import { startSand } from "@/components/scene/sand";

/** Exponential smoothing that holds its feel at any frame rate. */
const approach = (from: number, to: number, rate: number, dt: number) =>
  to + (from - to) * Math.exp(-rate * dt);

const pad = (value: number, length: number) =>
  String(Math.max(0, Math.round(value))).padStart(length, "0");

export const FlightControl = () => {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const hero = anchor.current?.closest<HTMLElement>("[data-hero]");
    if (hero === null || hero === undefined) {
      return;
    }
    const find = <T extends Element>(selector: string) =>
      hero.querySelector<T>(selector);
    const craft = find<HTMLElement>("[data-craft]");
    const frame = find<HTMLElement>("[data-craft-frame]");
    const shadow = find<HTMLElement>("[data-craft-shadow]");
    const canvas = find<HTMLCanvasElement>("[data-sand]");
    const tape = find<HTMLElement>("[data-hud-tape]");
    const layers = [...hero.querySelectorAll<HTMLElement>("[data-depth]")].map(
      (element) => ({ depth: Number(element.dataset.depth), element })
    );
    const readouts = new Map(
      [...hero.querySelectorAll<HTMLElement>("[data-hud]")].map((element) => [
        element.dataset.hud ?? "",
        { element, text: element.textContent ?? "" },
      ])
    );
    const write = (key: string, text: string) => {
      const readout = readouts.get(key);
      if (readout !== undefined && readout.text !== text) {
        readout.text = text;
        readout.element.textContent = text;
      }
    };

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const night = () => document.documentElement.classList.contains("dark");
    const band = find<HTMLElement>(".hero-band");
    // The far ridge sits about a fifth of the way down the dune band.
    const ground = () =>
      band === null
        ? hero.offsetHeight * 0.6
        : band.offsetTop + band.offsetHeight * 0.2;
    const sand = canvas === null ? null : startSand(canvas, night(), ground);

    // Keep the star field clear behind the headline and the pitch: measure where their text actually runs
    // (a range hugs the lines; the blocks are full width) and hand the boxes to the mask in scene.css.
    const title = find<HTMLElement>(".hero-title");
    const lower = [".hero-pitch", ".hero-actions > *"].flatMap((selector) => [
      ...hero.querySelectorAll<HTMLElement>(selector),
    ]);
    const extent = (element: HTMLElement) => {
      if (element.children.length > 0) {
        return element.getBoundingClientRect();
      }
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect();
    };
    const clear = () => {
      const origin = hero.getBoundingClientRect();
      const mark = (name: string, boxes: readonly DOMRect[]) => {
        const left = Math.min(...boxes.map((box) => box.left));
        const top = Math.min(...boxes.map((box) => box.top));
        const right = Math.max(...boxes.map((box) => box.right));
        const bottom = Math.max(...boxes.map((box) => box.bottom));
        const margin = 18;
        hero.style.setProperty(
          `--${name}-x`,
          `${left - origin.left - margin}px`
        );
        hero.style.setProperty(`--${name}-y`, `${top - origin.top - margin}px`);
        hero.style.setProperty(`--${name}-w`, `${right - left + margin * 2}px`);
        hero.style.setProperty(`--${name}-h`, `${bottom - top + margin * 2}px`);
      };
      if (title !== null) {
        mark("title", [extent(title)]);
      }
      if (lower.length > 0) {
        mark("pitch", lower.map(extent));
      }
    };
    const copy = new ResizeObserver(clear);
    if (title?.parentElement) {
      copy.observe(title.parentElement);
    }
    // Web fonts can rewrap the headline without resizing its block.
    void document.fonts.ready.then(clear);

    const pointer = { x: 0, y: 0 };
    const smooth = { lift: 0, x: 0, y: 0 };
    let time = 0;
    let last = 0;
    let frameId = 0;
    let visible = true;

    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") {
        return;
      }
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    };

    // One frame of the flight. `loop` keeps drawing while the hero runs; when it is still (reduced motion,
    // off screen, hidden tab) a single frame puts the craft, layers and HUD in place.
    const draw = (now: number) => {
      const dt = Math.min(0.05, last === 0 ? 0.016 : (now - last) / 1000);
      last = now;
      time += dt;
      const height = hero.offsetHeight;
      const width = hero.offsetWidth;
      // With reduced motion this is the resting frame: no climb, no parallax, no lean, nothing eased.
      const resting = still.matches;
      const scrolled = resting ? 0 : Math.min(window.scrollY, height);
      const lift = scrolled / height;
      const ease = resting ? Number.POSITIVE_INFINITY : 1;
      smooth.x = approach(smooth.x, resting ? 0 : pointer.x, 2.4 * ease, dt);
      smooth.y = approach(smooth.y, resting ? 0 : pointer.y, 2.4 * ease, dt);
      smooth.lift = approach(smooth.lift, lift, 6 * ease, dt);

      // Hover and drift: two slow sines that never quite repeat, plus a pull toward the pointer.
      const driftX =
        Math.sin(time * 0.43) * width * 0.018 + smooth.x * width * 0.09;
      const driftY =
        Math.sin(time * 0.91) * 7 +
        Math.cos(time * 0.37 + 1) * 5 +
        smooth.y * 10;
      const climb = smooth.lift * height * 0.62;
      const roll =
        -smooth.x * 24 +
        Math.sin(time * 1.3) * 2.5 -
        (resting ? 0 : pointer.x - smooth.x) * 30;
      const yaw = smooth.x * 9 + Math.sin(time * 0.43 + 0.6) * 2;
      const pitch = 42 - smooth.lift * 16 + smooth.y * 5;
      if (craft !== null) {
        craft.style.transform = `translate3d(${driftX.toFixed(1)}px, ${(driftY - climb).toFixed(1)}px, 0) scale(${(1 - smooth.lift * 0.55).toFixed(3)})`;
      }
      if (frame !== null) {
        frame.style.transform = `rotateX(${pitch.toFixed(2)}deg) rotateY(${roll.toFixed(2)}deg) rotateZ(${yaw.toFixed(2)}deg)`;
      }
      if (shadow !== null) {
        // The shadow stays on the ground: it lags the craft a little, spreads and fades as the craft climbs.
        const spread = 1 + smooth.lift * 1.4;
        shadow.style.transform = `translate3d(${(driftX * 0.92 - smooth.x * 14).toFixed(1)}px, ${(Math.sin(time * 0.43) * 6 + smooth.lift * 40).toFixed(1)}px, 0) rotate(${(yaw * 0.8).toFixed(2)}deg) scale(${spread.toFixed(3)}, ${(spread * 0.42).toFixed(3)})`;
        shadow.style.opacity = Math.max(0, 1 - smooth.lift * 2.2).toFixed(3);
      }
      for (const layer of layers) {
        const along = -smooth.x * layer.depth * 26;
        const behind = scrolled * (1 - layer.depth) * 0.42;
        layer.element.style.transform = `translate3d(${along.toFixed(1)}px, ${behind.toFixed(1)}px, 0)`;
      }

      const wind = sand?.step(dt, smooth.x) ?? 14;
      const base = night() ? 90 : 270;
      const heading = (((base + yaw * 2.2 + smooth.x * 8) % 360) + 360) % 360;
      if (tape !== null) {
        // 36 ticks per turn at 10°: slide the tape so the caret sits on the heading.
        tape.style.transform = `translate3d(${(-heading * 2.4).toFixed(1)}px, 0, 0)`;
      }
      const page = document.documentElement;
      const sortie =
        (window.scrollY / Math.max(1, page.scrollHeight - window.innerHeight)) *
        100;
      write("heading", `${pad(heading, 3)}°`);
      write("altitude", pad(40 + smooth.lift * 1960, 4));
      write("wind", `${night() ? "190" : "010"}° ${pad(wind, 2)}`);
      write("sortie", pad(sortie, 2));
    };

    const loop = (now: number) => {
      draw(now);
      frameId = requestAnimationFrame(loop);
    };

    const run = () => {
      const shouldRun = visible && !document.hidden && !still.matches;
      hero.toggleAttribute("data-paused", !shouldRun);
      if (shouldRun && frameId === 0) {
        last = 0;
        frameId = requestAnimationFrame(loop);
      } else if (!shouldRun && frameId !== 0) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
      if (!shouldRun && still.matches) {
        draw(performance.now());
      }
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      run();
    });
    observer.observe(hero);
    const themeWatch = new MutationObserver(() => {
      sand?.theme(night());
      // Heading and wind turn with the theme; redraw them if nothing else will.
      if (frameId === 0) {
        draw(performance.now());
      }
    });
    themeWatch.observe(document.documentElement, {
      attributeFilter: ["class"],
    });
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("visibilitychange", run);
    still.addEventListener("change", run);
    hero.dataset.ready = "";
    run();

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      copy.disconnect();
      themeWatch.disconnect();
      sand?.stop();
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", run);
      still.removeEventListener("change", run);
    };
  }, []);

  return <span hidden ref={anchor} />;
};
