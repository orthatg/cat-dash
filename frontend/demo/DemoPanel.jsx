// The demo's settings panel: a gear button in the header opens a panel with scenario presets
// and a control for every field of the demo model. Changes apply live.

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useRef } from "react";
import { historySource } from "./api.js";
import { sections } from "./fields.js";
import { SCENARIOS, store } from "./model.js";

const GEAR =
  '<path d="M10.3 3.3a1.7 1.7 0 0 1 3.4 0 1.7 1.7 0 0 0 2.6 1.1 1.7 1.7 0 0 1 2.4 2.4 1.7 1.7 0 0 0 1 2.6 1.7 1.7 0 0 1 0 3.4 1.7 1.7 0 0 0-1 2.6 1.7 1.7 0 0 1-2.4 2.4 1.7 1.7 0 0 0-2.6 1 1.7 1.7 0 0 1-3.4 0 1.7 1.7 0 0 0-2.6-1 1.7 1.7 0 0 1-2.4-2.4 1.7 1.7 0 0 0-1-2.6 1.7 1.7 0 0 1 0-3.4 1.7 1.7 0 0 0 1-2.6 1.7 1.7 0 0 1 2.4-2.4 1.7 1.7 0 0 0 2.6-1.1Z"/><circle cx="12" cy="12" r="3"/>';

/** Re-render on every store change (the store mutates its settings object in place). */
function useStore() {
  const [, bump] = useReducer((count) => count + 1, 0);
  useEffect(() => store.onChange(bump), []);
  useEffect(() => {
    historySource.listeners.add(bump);
    return () => {
      historySource.listeners.delete(bump);
    };
  }, []);
  return store.get();
}

const read = (settings, path) => path.split(".").reduce((value, key) => value?.[key], settings);

export function GearButton({ open, onToggle, buttonRef }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="demo-gear"
      aria-label="Demo settings"
      aria-controls="demo-panel"
      aria-expanded={open}
      onClick={onToggle}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: GEAR }} />
    </button>
  );
}

function Control({ field, settings, set }) {
  const id = `demo-${field.path.replace(/\./g, "-")}`;
  const value = read(settings, field.path);
  if (field.type === "check") {
    return (
      <label className="demo-row demo-check" htmlFor={id}>
        <input type="checkbox" id={id} checked={!!value} onChange={(e) => set(field.path, e.target.checked)} />
        <span>{field.label}</span>
      </label>
    );
  }
  if (field.type === "select") {
    return (
      <div className="demo-row">
        <label htmlFor={id}>{field.label}</label>
        <select id={id} value={value} onChange={(e) => set(field.path, e.target.value)}>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div className="demo-row demo-range">
      <label htmlFor={id}>{field.label}</label>
      <output htmlFor={id}>{`${value} ${field.unit}`}</output>
      <input
        type="range"
        id={id}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        onChange={(e) => set(field.path, Number(e.target.value))}
      />
    </div>
  );
}

/** Says which history the charts show; the snapshot falls back to generated without the file. */
function SourceNote({ settings }) {
  return <p className="demo-note">{sourceText(settings)}</p>;
}

function sourceText(settings) {
  if (historySource.current === "snapshot") {
    return "Real history saved in snapshot.json, moved to end today. Today's numbers come from the panel.";
  }
  if (settings.historySource === "snapshot") return "No snapshot.json, so the charts show generated history.";
  return "Showing generated history.";
}

/** One entry of a section: a subheading, the history-source note, or a control. */
function Field({ field, settings, set }) {
  if (field.heading) return <p className="demo-sub">{field.heading}</p>;
  if (field.note) return <SourceNote settings={settings} />;
  return <Control field={field} settings={settings} set={set} />;
}

export function DemoPanel({ open, onClose, gearRef }) {
  const settings = useStore();
  const queryClient = useQueryClient();
  const panelRef = useRef(null);
  const active = store.active();

  // History and the Roomba are fetched, not pushed: fetch them again shortly after edits.
  const refreshTimer = useRef(0);
  const refreshSoon = () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => queryClient.invalidateQueries(), 250);
  };
  const set = (path, value) => {
    store.set(path, value);
    refreshSoon();
  };
  const pickScenario = (id) => {
    store.useScenario(id);
    refreshSoon();
  };

  // Keep ?scenario= in the URL, so a scenario can be linked.
  useEffect(() => {
    const url = new URL(location.href);
    if (active) url.searchParams.set("scenario", active);
    else url.searchParams.delete("scenario");
    history.replaceState(null, "", url);
  }, [active]);

  // Escape or a click outside closes it.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        onClose();
        gearRef.current?.focus();
      }
    };
    const onDown = (e) => {
      if (!panelRef.current?.contains(e.target) && !gearRef.current?.contains(e.target)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, onClose, gearRef]);

  return (
    <div ref={panelRef} className="demo-panel" id="demo-panel" role="dialog" aria-label="Demo data" hidden={!open}>
      <div className="demo-head">
        <p className="demo-title">Demo data</p>
        <button type="button" className="demo-link" onClick={() => pickScenario("all-clear")}>
          Reset
        </button>
        <button type="button" className="demo-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="demo-label">Scenarios</p>
      <div className="demo-chips">
        {SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            type="button"
            className="demo-chip"
            aria-pressed={sc.id === active}
            onClick={() => pickScenario(sc.id)}
          >
            {sc.label}
          </button>
        ))}
      </div>
      {sections().map((sec) => (
        <details key={sec.title} className="demo-section" open={sec.open}>
          <summary>{sec.title}</summary>
          {sec.fields.map((field, index) => (
            <Field key={field.path ?? index} field={field} settings={settings} set={set} />
          ))}
        </details>
      ))}
    </div>
  );
}
