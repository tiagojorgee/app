import { useEffect, useState, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import axios from "axios";
import { toast } from "sonner";
import { Download, Share2, Copy, Youtube, ArrowLeft, Play } from "lucide-react";

const BACKEND = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND}/api`;

const STAGE_LABELS = {
  queued: "Na fila",
  writing_script: "Escrevendo roteiro",
  composing_slides: "Compondo slides",
  rendering_video: "Renderizando vídeo",
  complete: "Concluído",
  error: "Erro",
};

export default function Result() {
  const { id } = useParams();
  const [task, setTask] = useState(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const { data } = await axios.get(`${API}/tasks/${id}`);
        if (!mounted) return;
        setTask(data);
        if (data.status !== "done" && data.status !== "error") {
          setTimeout(poll, 2500);
        }
      } catch (e) {
        if (mounted) setTimeout(poll, 3000);
      }
    };
    poll();
    return () => { mounted = false; };
  }, [id]);

  const videoUrl = task?.video_url ? `${BACKEND}${task.video_url}` : null;
  const shareUrl = videoUrl;

  const copyShare = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    toast.success("Link copiado");
  };

  const openYoutube = () => {
    window.open("https://studio.youtube.com/", "_blank");
    toast.info("Baixe o MP4 e envie ao YouTube Studio");
  };

  const stageLabel = STAGE_LABELS[task?.stage] || task?.stage || "…";

  const slides = task?.slides || [];
  const activeSlide = useMemo(() => slides[active] || null, [slides, active]);

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-10">
      <div className="flex items-center justify-between mb-8">
        <Link to="/" data-testid="back-link" className="text-xs uppercase tracking-widest text-gray-400 hover:text-[#FACC15] flex items-center gap-2">
          <ArrowLeft className="w-4 h-4" /> Voltar
        </Link>
        <div className="text-xs uppercase tracking-widest text-gray-500 font-mono">
          Task <span className="text-white">{id}</span>
        </div>
      </div>

      {/* Prompt */}
      {task && (
        <div className="border border-[#27272A] bg-[#121212] p-6 mb-8">
          <div className="text-[10px] uppercase tracking-[0.3em] text-[#FACC15] mb-2">Pergunta</div>
          <div data-testid="task-prompt" className="text-lg font-mono">{task.prompt}</div>
        </div>
      )}

      {/* Progress */}
      {task && task.status !== "done" && task.status !== "error" && (
        <div className="border border-[#27272A] bg-[#121212] p-6 mb-8">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-widest text-[#FACC15]" data-testid="task-stage">
              {stageLabel}
            </div>
            <div className="text-xs font-mono text-gray-400">{task.progress || 0}%</div>
          </div>
          <div className="h-2 progress-indeterminate" />
        </div>
      )}

      {task?.status === "error" && (
        <div className="border-2 border-red-500/50 bg-[#1A0A0A] p-6 mb-8" data-testid="task-error">
          <div className="text-red-400 uppercase text-xs tracking-widest mb-2">Erro</div>
          <div className="text-sm text-gray-300 font-mono">{task.error}</div>
        </div>
      )}

      {/* Video player when ready */}
      {task?.status === "done" && videoUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-10">
          <div className="lg:col-span-8 border-2 border-[#FACC15] bg-black">
            <video
              data-testid="result-video"
              src={videoUrl}
              controls
              className="w-full aspect-video bg-black"
            />
          </div>
          <div className="lg:col-span-4 space-y-3">
            <a
              data-testid="download-mp4-btn"
              href={videoUrl}
              download
              className="btn-brutalist bg-[#FACC15] hover:bg-[#EAB308] text-black font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center justify-between"
            >
              <span className="flex items-center gap-3"><Download className="w-5 h-5" /> Baixar MP4</span>
              <span className="text-xs">.mp4</span>
            </a>
            <button
              data-testid="share-link-btn"
              onClick={copyShare}
              className="btn-brutalist bg-transparent border-2 border-[#27272A] hover:border-white text-white font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center gap-3"
            >
              <Copy className="w-5 h-5" /> Copiar link público
            </button>
            <button
              data-testid="youtube-btn"
              onClick={openYoutube}
              className="btn-brutalist bg-transparent border-2 border-[#27272A] hover:border-white text-white font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center gap-3"
            >
              <Youtube className="w-5 h-5" /> Publicar no YouTube
            </button>
            <div className="border border-[#27272A] p-4 text-xs text-gray-500 font-mono leading-relaxed">
              O link público serve o MP4 direto do servidor. Para publicar no YouTube, faça o download e envie via YouTube Studio.
            </div>
          </div>
        </div>
      )}

      {/* Slides preview */}
      {slides.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Film strip */}
          <div className="lg:col-span-3">
            <div className="text-xs uppercase tracking-widest text-gray-500 mb-3">Slides</div>
            <div className="space-y-2 max-h-[640px] overflow-y-auto pr-2">
              {slides.map((s, i) => (
                <button
                  key={i}
                  data-testid={`slide-thumb-${i}`}
                  onClick={() => setActive(i)}
                  className={`w-full text-left border-2 p-3 transition-colors ${
                    i === active ? "border-[#FACC15] bg-[#121212]" : "border-[#27272A] bg-[#121212] hover:border-[#52525B]"
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[10px] font-mono text-[#FACC15]">{String(i + 1).padStart(2, "0")}</span>
                    <span className="text-[10px] uppercase tracking-widest text-gray-500">Slide</span>
                  </div>
                  <div className="text-sm font-bold uppercase leading-tight line-clamp-2">{s.title}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Active slide */}
          <div className="lg:col-span-9">
            {activeSlide && (
              <div className="border-2 border-[#27272A] bg-[#121212]" data-testid="active-slide">
                {activeSlide.image_url ? (
                  <img
                    src={`${BACKEND}${activeSlide.image_url}`}
                    alt={activeSlide.title}
                    className="w-full aspect-video object-cover border-b border-[#27272A]"
                  />
                ) : (
                  <div className="w-full aspect-video bg-[#0A0A0A] flex items-center justify-center border-b border-[#27272A]">
                    <span className="text-xs uppercase tracking-widest text-gray-600">renderizando…</span>
                  </div>
                )}
                <div className="p-6">
                  <div className="text-[10px] uppercase tracking-[0.3em] text-[#FACC15] mb-2">
                    Slide {String(active + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
                  </div>
                  <h2 className="font-display text-3xl uppercase mb-4 leading-tight">{activeSlide.title}</h2>
                  <ul className="space-y-2 mb-6">
                    {(activeSlide.bullets || []).map((b, i) => (
                      <li key={i} className="flex gap-3 text-sm text-gray-300">
                        <span className="w-3 h-3 bg-[#FACC15] mt-1 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="border-t border-[#27272A] pt-4">
                    <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Narração</div>
                    <p className="text-sm text-gray-400 italic">{activeSlide.narration}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
