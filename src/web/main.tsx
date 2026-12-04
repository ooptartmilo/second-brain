import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The fonts ship with the app (no font CDN: the app makes no outside calls). Source Serif's optical-size axis keeps it crisp from body text to titles.
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/inter";
import "./styles.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
