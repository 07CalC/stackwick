import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "./api";
import { SignIn } from "./sign-in";
import { SessionWorkspace } from "./workspace";
import "./dashboard.css";

function Dashboard() {
  const [session, setSession] = useState<Session | null>(null);
  return session ? (
    <SessionWorkspace session={session} onExit={() => setSession(null)} />
  ) : (
    <SignIn onSignIn={setSession} />
  );
}

const root = document.getElementById("dashboard-root");
if (!root) throw new Error("Dashboard root is missing");
createRoot(root).render(<Dashboard />);
