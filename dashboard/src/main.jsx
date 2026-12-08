import { Component, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { Module } from "./components/ui";
import { auth, configError, signIn } from "./firebase";
import "./App.css";

// Show what went wrong instead of a blank page.
const Problem = ({ title, lines }) => (
  <div style={{ maxWidth: 640, margin: "48px auto", padding: 24, font: "15px/1.6 system-ui, sans-serif", color: "#24201C" }}>
    <h1 style={{ fontSize: 20, margin: "0 0 12px" }}>{title}</h1>
    {lines.map((l, i) => <p key={i} style={{ margin: "6px 0" }}>{l}</p>)}
  </div>
);

// Shown when the database refuses to be read. Reloads after signing in, so every read starts again.
function SignIn() {
  const user = auth.currentUser?.email;
  const [msg, setMsg] = useState(user ? `${user} is signed in but has no access. Add its User UID under "admins" in the database, or use another account.` : null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await signIn(f.get("email"), f.get("password"));
      window.location.reload();
    } catch (err) {
      setMsg(`Could not sign in (${err?.code || err}).`);
      setBusy(false);
    }
  };
  return (
    <main style={{ maxWidth: 380, margin: "48px auto", padding: "0 12px" }}>
      <Module title="Sign in" sub="Asset Tracker">
        <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
          <label>Email <input className="search" name="email" type="email" autoComplete="username" required /></label>
          <label>Password <input className="search" name="password" type="password" autoComplete="current-password" required /></label>
          {msg && <p className="note warn" role="alert">{msg}</p>}
          <button className="btn p" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
      </Module>
    </main>
  );
}

class Boundary extends Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err?.code === "PERMISSION_DENIED") return <SignIn />;
    return this.state.err
      ? <Problem title="The dashboard hit an error" lines={[String(this.state.err?.message || this.state.err), "Open the browser console (F12) for the full trace."]} />
      : this.props.children;
  }
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    {configError
      ? <Problem title="Firebase settings are missing" lines={[configError, "Copy .env.example to .env in the dashboard folder, fill in the values from the Firebase console (Project settings, Your apps, Web), then stop and restart npm run dev."]} />
      : <Boundary><App /></Boundary>}
  </StrictMode>
);
