import "@/index.css";
import { BrowserRouter, Routes, Route, Link, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/AuthContext";
import Home from "@/pages/Home";
import Result from "@/pages/Result";
import Library from "@/pages/Library";
import AuthCallback from "@/pages/AuthCallback";
import { LogOut, LogIn } from "lucide-react";

function UserPill() {
  const { user, loading, login, logout } = useAuth();
  if (loading) return <div className="text-[10px] uppercase tracking-widest text-gray-600 px-4">…</div>;
  if (!user) {
    return (
      <button
        data-testid="login-btn"
        onClick={login}
        className="btn-brutalist bg-[#FACC15] hover:bg-[#EAB308] text-black font-bold uppercase tracking-widest text-xs px-4 py-2 flex items-center gap-2"
      >
        <LogIn className="w-4 h-4" /> Entrar
      </button>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <div className="hidden sm:flex items-center gap-2">
        {user.picture && <img src={user.picture} alt="" className="w-7 h-7 object-cover" />}
        <span className="text-xs font-mono text-gray-300 truncate max-w-[140px]" data-testid="user-email">{user.email}</span>
      </div>
      <button
        data-testid="logout-btn"
        onClick={logout}
        className="text-gray-400 hover:text-[#FACC15] uppercase text-[10px] tracking-widest px-2 py-1 flex items-center gap-1"
      >
        <LogOut className="w-3.5 h-3.5" /> Sair
      </button>
    </div>
  );
}

function TopBar() {
  const loc = useLocation();
  return (
    <header className="border-b border-[#27272A] bg-[#0A0A0A] sticky top-0 z-20">
      <div className="max-w-7xl mx-auto px-6 lg:px-12 flex items-center justify-between h-16">
        <Link to="/" data-testid="brand-logo" className="flex items-center gap-3">
          <div className="w-8 h-8 bg-[#FACC15] flex items-center justify-center">
            <span className="text-black font-black text-lg">S</span>
          </div>
          <span className="font-display text-xl tracking-tight uppercase">SlideCast</span>
        </Link>
        <div className="flex items-center gap-4">
          <nav className="flex items-center gap-1">
            <Link to="/" data-testid="nav-home" className={`px-4 py-2 uppercase text-xs tracking-widest ${loc.pathname === "/" ? "text-[#FACC15]" : "text-gray-400 hover:text-white"}`}>Studio</Link>
            <Link to="/library" data-testid="nav-library" className={`px-4 py-2 uppercase text-xs tracking-widest ${loc.pathname === "/library" ? "text-[#FACC15]" : "text-gray-400 hover:text-white"}`}>Library</Link>
          </nav>
          <UserPill />
        </div>
      </div>
    </header>
  );
}

function AppRouter() {
  const location = useLocation();
  if (location.hash?.includes("session_id=")) return <AuthCallback />;
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/task/:id" element={<Result />} />
      <Route path="/library" element={<Library />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <div className="min-h-screen bg-[#0A0A0A] text-[#F4F4F5] grain">
          <TopBar />
          <main className="relative z-10">
            <AppRouter />
          </main>
          <footer className="border-t border-[#27272A] mt-24 py-8 text-center text-xs uppercase tracking-widest text-gray-600">
            SLIDECAST // TRANSFORM IDEAS INTO CINEMATIC SLIDES
          </footer>
          <Toaster theme="dark" position="bottom-right" />
        </div>
      </AuthProvider>
    </BrowserRouter>
  );
}
