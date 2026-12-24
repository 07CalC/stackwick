import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./dashboard.css";

const container = document.getElementById("app");
if (!container) throw new Error("Dashboard root is missing");
createRoot(container).render(<App />);
