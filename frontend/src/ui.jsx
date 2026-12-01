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
 * Cat portrait from assets/cats/<name>.jpg (lower-case); a colored disc if it's missing.
 * `size` is the whole circle, `image` the picture inside it.
 */
export function CatAvatar({ name, color, size = 32, image = size }) {
  const [missing, setMissing] = useState(false);
  return (
    <span
      className={`avatar${missing ? " no-photo" : ""}`}
      aria-hidden="true"
      style={{ "--ring": color || "var(--ink-3)", width: size, height: size }}
    >
      {name && !missing && (
        <img
          src={`assets/cats/${encodeURIComponent(name.toLowerCase())}.jpg`}
          alt=""
          loading="lazy"
          decoding="async"
          style={{ width: image, height: image }}
          onError={() => setMissing(true)}
        />
      )}
    </span>
  );
}

/** A progress ring. `p` 0..1; `cls` styles the fill; `mark` (0..1) draws a notch across the ring. */
export function Ring({ size, r, width, p, cls, label, mark, style }) {
  const c = 2 * Math.PI * r;
  const mid = size / 2;
  let notch = null;
  if (mark != null) {
    const a = mark * 2 * Math.PI - Math.PI / 2;
    const at = (rad) => [mid + rad * Math.cos(a), mid + rad * Math.sin(a)];
    // Stays inside the ring's band (r ± width/2), so it reads as a mark on the ring, not a hand.
    const [x1, y1] = at(r - width / 2 + 1);
    const [x2, y2] = at(r + width / 2 - 1);
    notch = <line className="ring-notch" x1={x1} y1={y1} x2={x2} y2={y2} />;
  }
  return (
    <svg className={`ring ${cls || ""}`} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} style={style}>
      <circle className="ring-track" cx={mid} cy={mid} r={r} strokeWidth={width} />
      <circle
        className="ring-fill"
        cx={mid}
        cy={mid}
        r={r}
        strokeWidth={width}
        strokeDasharray={`${(Math.max(0, Math.min(1, p)) * c).toFixed(1)} ${c.toFixed(1)}`}
        transform={`rotate(-90 ${mid} ${mid})`}
      />
      {notch}
    </svg>
  );
}

/**
 * Mounts the DOM node `build()` returns (from js/charts.js) and disposes it on unmount or when
 * `build` changes. A stopgap until the charts are React components.
 */
export function ImperativeNode({ build, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = build();
    ref.current.replaceChildren(node);
    return () => {
      node.dispose?.();
      node.remove();
    };
  }, [build]);
  return <div ref={ref} className={className} style={{ display: "contents" }} />;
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
