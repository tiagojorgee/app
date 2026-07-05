import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { Play, Clock, CheckCircle2, AlertCircle } from "lucide-react";
import { useAuth } from "@/AuthContext";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const LIBRARY_POLL_MS = 5000;

export default function Library() {
  const [tasks, setTasks] = useState([]);
  const { user, login, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    const fetchTasks = () =>
      axios.get(`${API}/tasks`).then((r) => setTasks(r.data)).catch((err) => console.warn("tasks fetch failed", err));
    fetchTasks();
    const t = setInterval(fetchTasks, LIBRARY_POLL_MS);
    return () => clearInterval(t);
  }, [loading, user]);

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-16">
      <div className="mb-10">
        <div className="text-[#FACC15] text-xs uppercase tracking-[0.3em] mb-4">// Biblioteca</div>
        <h1 className="font-display text-5xl uppercase leading-none">
          {user ? `${user.name.split(" ")[0]}, seus vídeos` : "Vídeos anônimos"}
        </h1>
        {!user && (
          <p className="text-sm text-gray-400 mt-4 max-w-2xl">
            Você está vendo vídeos anônimos deste dispositivo.{" "}
            <button data-testid="library-login-btn" onClick={login} className="text-[#FACC15] hover:underline uppercase tracking-widest text-xs">Entrar com Google</button>
            {" "}para salvar sua biblioteca.
          </p>
        )}
      </div>

      {tasks.length === 0 && (
        <div className="border border-dashed border-[#27272A] p-16 text-center" data-testid="empty-library">
          <div className="text-gray-500 uppercase text-xs tracking-widest">Nenhum vídeo ainda</div>
          <Link to="/" className="inline-block mt-4 text-[#FACC15] uppercase text-sm tracking-widest hover:underline">Criar o primeiro →</Link>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {tasks.map((t) => (
          <Link key={t.id} to={`/task/${t.id}`} data-testid={`library-item-${t.id}`}
            className="group border border-[#27272A] bg-[#121212] hover:border-[#FACC15] transition-colors">
            <div className={`${t.aspect_ratio === "9:16" ? "aspect-[9/16]" : "aspect-video"} bg-[#0A0A0A] border-b border-[#27272A] flex items-center justify-center relative overflow-hidden`}>
              {t.slides?.[0]?.image_url ? (
                <img src={`${process.env.REACT_APP_BACKEND_URL}${t.slides[0].image_url}`} alt=""
                  className="w-full h-full object-cover opacity-70 group-hover:opacity-100 transition-opacity" />
              ) : (
                <div className="text-gray-700 uppercase text-xs tracking-widest">Sem preview</div>
              )}
              {t.status === "done" && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="w-14 h-14 bg-[#FACC15] flex items-center justify-center">
                    <Play className="w-6 h-6 text-black" fill="black" />
                  </div>
                </div>
              )}
              <div className="absolute top-3 right-3 bg-black/70 px-2 py-1 text-[10px] font-mono text-white">{t.aspect_ratio || "16:9"}</div>
            </div>
            <div className="p-5">
              <div className="flex items-center gap-2 mb-2 text-[10px] uppercase tracking-widest">
                {t.status === "done" && <><CheckCircle2 className="w-3 h-3 text-[#FACC15]" /><span className="text-[#FACC15]">Pronto</span></>}
                {t.status === "error" && <><AlertCircle className="w-3 h-3 text-red-400" /><span className="text-red-400">Erro</span></>}
                {t.status !== "done" && t.status !== "error" && <><Clock className="w-3 h-3 text-gray-400 animate-pulse" /><span className="text-gray-400">Em andamento</span></>}
              </div>
              <div className="text-sm font-mono line-clamp-2 mb-3 min-h-[2.6rem]">{t.prompt}</div>
              <div className="text-[10px] uppercase tracking-widest text-gray-600 font-mono">{new Date(t.created_at).toLocaleString()}</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
