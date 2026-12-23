import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./dashboard.css";

const root = document.getElementById("app");
if (!root) throw new Error("Dashboard root is missing");
createRoot(root).render(<App />);
