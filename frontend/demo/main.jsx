// The demo page: the real dashboard on the local demo model, plus the settings panel.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Dashboard } from "../src/Dashboard.jsx";
import { DataSourceProvider } from "../src/data/source.js";
import { DemoPanel, GearButton } from "./DemoPanel.jsx";
import { demoSource } from "./source.js";

function DemoPage() {
  const [open, setOpen] = useState(false);
  const gearRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <Dashboard
      badge={<span className="demo-badge">Demo</span>}
      headerExtra={<GearButton open={open} onToggle={() => setOpen((wasOpen) => !wasOpen)} buttonRef={gearRef} />}
    >
      <DemoPanel open={open} onClose={close} gearRef={gearRef} />
    </Dashboard>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      <DataSourceProvider source={demoSource}>
        <DemoPage />
      </DataSourceProvider>
    </QueryClientProvider>
  </StrictMode>,
);
