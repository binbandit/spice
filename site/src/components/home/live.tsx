"use client";
// Marks its parent stage `data-live` while it is on screen and the tab is visible. Stage CSS animations and SVG
// (SMIL) animations run only then, so nothing below the fold spends a frame. Mark an SVG with
// `data-smil="<seconds>"`: the moment it holds still at for readers who asked for reduced motion.
import { useEffect, useRef } from "react";

export const Live = () => {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const stage = anchor.current?.parentElement;
    if (stage === null || stage === undefined) {
      return;
    }
    const svgs = [...stage.querySelectorAll<SVGSVGElement>("svg[data-smil]")];
    // Reduced motion: hold the SVG animations at a moment where everything is mid-flight.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    for (const svg of svgs) {
      if (still.matches) {
        svg.setCurrentTime(Number(svg.dataset.smil) || 0);
      }
    }
    let onScreen = false;
    const update = () => {
      const live = onScreen && !document.hidden && !still.matches;
      stage.toggleAttribute("data-live", live);
      for (const svg of svgs) {
        if (live) {
          svg.unpauseAnimations();
        } else {
          svg.pauseAnimations();
        }
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      if (onScreen) {
        stage.dataset.seen = "";
      }
      update();
    });
    observer.observe(stage);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return <span hidden ref={anchor} />;
};
