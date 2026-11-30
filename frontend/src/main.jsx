// The dashboard page: live data from the backend.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Dashboard } from "./Dashboard.jsx";
import { DataSourceProvider } from "./data/source.js";
import { liveSource } from "./data/live.js";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      <DataSourceProvider source={liveSource}>
        <Dashboard />
      </DataSourceProvider>
    </QueryClientProvider>
  </StrictMode>,
);
