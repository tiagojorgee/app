import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { useAuth } from "@/AuthContext";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function AuthCallback() {
  const nav = useNavigate();
  const { refresh } = useAuth();
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;

    const hash = window.location.hash || "";
    const m = hash.match(/session_id=([^&]+)/);
    if (!m) {
      nav("/", { replace: true });
      return;
    }
    const sessionId = m[1];
    (async () => {
      try {
        await axios.post(`${API}/auth/session`, { session_id: sessionId });
        await refresh();
      } catch (err) {
        console.warn("session exchange failed", err);
      }
      window.history.replaceState({}, document.title, "/");
      nav("/", { replace: true });
    })();
  }, [nav, refresh]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center" data-testid="auth-callback">
      <div className="text-xs uppercase tracking-widest text-[#FACC15]">Autenticando…</div>
    </div>
  );
}
