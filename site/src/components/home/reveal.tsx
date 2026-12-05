"use client";
import { useEffect, useRef } from "react";
import type { ComponentProps } from "react";

/**
 * A block that plays its entrance (home.css, `[data-reveal="waiting"]`) when it scrolls into view. Only what
 * starts below the fold waits, so nothing on screen at load blinks out; without script, or for people who ask for
 * less motion, everything simply shows.
 */
export const Reveal = (props: ComponentProps<"div">) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    const belowFold =
      element !== null &&
      element.getBoundingClientRect().top > window.innerHeight;
    if (
      !belowFold ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    element.dataset.reveal = "waiting";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          element.dataset.reveal = "shown";
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref} {...props} />;
};
