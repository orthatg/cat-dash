// Small shared pieces: pictograms, cat portraits, progress rings, and a wrapper that mounts the
// existing (non-React) chart code.

import { replaceEqualDeep } from "@tanstack/react-query";
import { memo, useEffect, useRef, useState } from "react";
import { ICONS } from "../js/dom.js";

/**
 * A card that renders again only when its props change in value, not just in identity:
 * read-outs are plain data, worked out afresh on every clock tick even when the words
 * haven't changed.
 */
export const cardMemo = (Card) => memo(Card, (prev, next) => replaceEqualDeep(prev, next) === prev);

/** 24px duotone pictogram. Decorative unless it has a `label`. */
export function Pictogram({ name, size = 20, label }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`picto picto-${name}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" })}
      dangerouslySetInnerHTML={{ __html: ICONS[name] || "" }} // static, trusted markup only
    />
  );
}

/**
 * Cat portrait from assets/cats/<name>.jpg (lower-case); a colored disc if it's missing. Its
 * size is set in CSS for each place it appears (`--avatar`); its ring takes `color`, or the
 * `--ring` of the card it's in.
 */
export function CatAvatar({ name, color }) {
  const [missing, setMissing] = useState(false);
  return (
    <span
      className={`avatar${missing ? " no-photo" : ""}`}
      aria-hidden="true"
      style={color ? { "--ring": color } : undefined}
    >
      {name && !missing && (
        <img
          src={`assets/cats/${encodeURIComponent(name.toLowerCase())}.jpg`}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setMissing(true)}
        />
      )}
    </span>
  );
}

/**
 * A progress ring. `fraction` 0..1 (more is drawn as full); `cls` styles the fill; `mark` (0..1)
 * draws a notch across the ring. CSS draws the fill length and turns the notch (`--p`, `--mark`).
 */
export function Ring({ size, radius, width, fraction, cls, label, mark }) {
  const mid = size / 2;
  return (
    <svg
      className={`ring ${cls || ""}`}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      style={mark == null ? { "--p": fraction } : { "--p": fraction, "--mark": mark }}
    >
      <circle className="ring-track" cx={mid} cy={mid} r={radius} strokeWidth={width} />
      <circle className="ring-fill" cx={mid} cy={mid} r={radius} strokeWidth={width} pathLength={100} />
      {/* At 12 o'clock, inside the ring's band (radius ± width/2), so it reads as a mark, not a hand. */}
      {mark != null && (
        <line
          className="ring-notch"
          x1={mid}
          x2={mid}
          y1={mid - radius + width / 2 - 1}
          y2={mid - radius - width / 2 + 1}
        />
      )}
    </svg>
  );
}

/**
 * Mounts the DOM node `build()` returns (from js/charts.js) and disposes it on unmount or when
 * `build` changes. A stopgap until the charts are React components.
 */
export function ImperativeNode({ build, className = "chart-slot" }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = build();
    ref.current.replaceChildren(node);
    return () => {
      node.dispose?.();
      node.remove();
    };
  }, [build]);
  return <div ref={ref} className={className} />;
}

/** Redraws `draw(el)` (from js/charts.js) whenever the element's width changes. */
export function ImperativeChart({ draw, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    let last = 0;
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w && Math.abs(w - last) > 4) {
        last = w;
        draw(el);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [draw]);
  return <div ref={ref} className={className} />;
}
