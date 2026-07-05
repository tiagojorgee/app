import "@/index.css";
import { BrowserRouter, Routes, Route, Link, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import Home from "@/pages/Home";
import Result from "@/pages/Result";
import Library from "@/pages/Library";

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
        <nav className="flex items-center gap-1">
          <Link
            to="/"
            data-testid="nav-home"
            className={`px-4 py-2 uppercase text-xs tracking-widest ${loc.pathname === "/" ? "text-[#FACC15]" : "text-gray-400 hover:text-white"}`}
          >
            Studio
          </Link>
          <Link
            to="/library"
            data-testid="nav-library"
            className={`px-4 py-2 uppercase text-xs tracking-widest ${loc.pathname === "/library" ? "text-[#FACC15]" : "text-gray-400 hover:text-white"}`}
          >
            Library
          </Link>
        </nav>
      </div>
    </header>
  );
}

function Marquee() {
  const items = [
    "AI SLIDE VIDEO GENERATOR",
    "CLAUDE SONNET 4.5",
    "OPENAI NARRATION",
    "MP4 EXPORT",
    "PUBLISH INSTANTLY",
    "TYPE A QUESTION",
    "GET A CINEMATIC EXPLAINER",
  ];
  return (
    <div className="border-b border-[#27272A] bg-[#0A0A0A] overflow-hidden py-3">
      <div className="marquee font-mono text-xs uppercase tracking-widest text-gray-500">
        {[...items, ...items, ...items].map((t, i) => (
          <span key={i} className="flex items-center gap-3 shrink-0">
            <span className="w-1.5 h-1.5 bg-[#FACC15]" /> {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#0A0A0A] text-[#F4F4F5] grain">
        <TopBar />
        <Marquee />
        <main className="relative z-10">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/task/:id" element={<Result />} />
            <Route path="/library" element={<Library />} />
          </Routes>
        </main>
        <footer className="border-t border-[#27272A] mt-24 py-8 text-center text-xs uppercase tracking-widest text-gray-600">
          SLIDECAST // TRANSFORM IDEAS INTO CINEMATIC SLIDES
        </footer>
        <Toaster theme="dark" position="bottom-right" />
      </div>
    </BrowserRouter>
  );
}
