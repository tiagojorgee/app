import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import axios from "axios";
import { toast } from "sonner";
import { Download, Copy, Youtube, ArrowLeft, Edit3, RefreshCw, Save, X } from "lucide-react";

const BACKEND = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND}/api`;

const POLL_INTERVAL_MS = 2500;
const RERENDER_START_DELAY_MS = 1500;
const POLL_RETRY_MS = 3000;

const STAGE_LABELS = {
  queued: "Na fila",
  writing_script: "Escrevendo roteiro",
  composing_slides: "Compondo slides",
  rendering_video: "Renderizando vídeo",
  rerendering: "Recompondo vídeo",
  complete: "Concluído",
  error: "Erro",
};

export default function Result() {
  const { id } = useParams();
  const [task, setTask] = useState(null);
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [rerendering, setRerendering] = useState(false);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const { data } = await axios.get(`${API}/tasks/${id}`);
        if (!mounted) return;
        setTask(data);
        if (data.status !== "done" && data.status !== "error") setTimeout(poll, POLL_INTERVAL_MS);
      } catch (err) {
        console.warn("task poll failed", err);
        if (mounted) setTimeout(poll, POLL_RETRY_MS);
      }
    };
    poll();
    return () => { mounted = false; };
  }, [id]);

  const videoUrl = task?.video_url ? `${BACKEND}${task.video_url}?t=${task.progress}` : null;
  const slides = task?.slides || [];
  const activeSlide = useMemo(() => slides[active] || null, [slides, active]);
  const aspect = task?.aspect_ratio || "16:9";
  const videoAspectClass = aspect === "9:16" ? "aspect-[9/16] max-h-[80vh] mx-auto" : "aspect-video";

  const startEdit = () => {
    if (!activeSlide) return;
    setDraft({
      title: activeSlide.title,
      bullets: [...(activeSlide.bullets || [])],
      narration: activeSlide.narration,
      image_prompt: activeSlide.image_prompt,
    });
    setEditing(true);
  };

  const cancelEdit = () => { setEditing(false); setDraft(null); };

  const saveEdit = async () => {
    try {
      await axios.patch(`${API}/tasks/${id}/slides/${active}`, draft);
      toast.success("Slide atualizado");
      setEditing(false);
      const { data } = await axios.get(`${API}/tasks/${id}`);
      setTask(data);
    } catch (err) {
      console.warn("save slide failed", err);
      toast.error("Erro ao salvar");
    }
  };

  const rerenderSlide = async (index) => {
    setRerendering(true);
    try {
      await axios.post(`${API}/tasks/${id}/rerender`, null, { params: { index } });
      toast.success("Re-renderizando slide");
      const poll = async () => {
        const { data } = await axios.get(`${API}/tasks/${id}`);
        setTask(data);
        if (data.status === "done" || data.status === "error") {
          setRerendering(false);
        } else setTimeout(poll, POLL_INTERVAL_MS);
      };
      setTimeout(poll, RERENDER_START_DELAY_MS);
    } catch (err) { console.warn("rerender slide failed", err); toast.error("Erro"); setRerendering(false); }
  };

  const rerenderAll = async () => {
    setRerendering(true);
    try {
      await axios.post(`${API}/tasks/${id}/rerender`);
      toast.success("Re-renderizando tudo");
      const poll = async () => {
        const { data } = await axios.get(`${API}/tasks/${id}`);
        setTask(data);
        if (data.status === "done" || data.status === "error") setRerendering(false);
        else setTimeout(poll, POLL_INTERVAL_MS);
      };
      setTimeout(poll, RERENDER_START_DELAY_MS);
    } catch (err) { console.warn("rerender all failed", err); toast.error("Erro"); setRerendering(false); }
  };

  const copyShare = () => {
    if (!videoUrl) return;
    navigator.clipboard.writeText(`${BACKEND}${task.video_url}`);
    toast.success("Link copiado");
  };

  const stageLabel = STAGE_LABELS[task?.stage] || task?.stage || "…";

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-10">
      <div className="flex items-center justify-between mb-8">
        <Link to="/" data-testid="back-link" className="text-xs uppercase tracking-widest text-gray-400 hover:text-[#FACC15] flex items-center gap-2">
          <ArrowLeft className="w-4 h-4" /> Voltar
        </Link>
        <div className="text-xs uppercase tracking-widest text-gray-500 font-mono">
          <span className="text-white">{aspect}</span> · Task <span className="text-white">{id}</span>
        </div>
      </div>

      {task && (
        <div className="border border-[#27272A] bg-[#121212] p-6 mb-8">
          <div className="text-[10px] uppercase tracking-[0.3em] text-[#FACC15] mb-2">Pergunta</div>
          <div data-testid="task-prompt" className="text-lg font-mono">{task.prompt}</div>
        </div>
      )}

      {task && task.status !== "done" && task.status !== "error" && (
        <div className="border border-[#27272A] bg-[#121212] p-6 mb-8">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-widest text-[#FACC15]" data-testid="task-stage">{stageLabel}</div>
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

      {task?.status === "done" && videoUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-10">
          <div className="lg:col-span-8 border-2 border-[#FACC15] bg-black">
            <video data-testid="result-video" src={videoUrl} controls className={`w-full ${videoAspectClass} bg-black`} />
          </div>
          <div className="lg:col-span-4 space-y-3">
            <a data-testid="download-mp4-btn" href={videoUrl} download
              className="btn-brutalist bg-[#FACC15] hover:bg-[#EAB308] text-black font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center justify-between">
              <span className="flex items-center gap-3"><Download className="w-5 h-5" /> Baixar MP4</span>
              <span className="text-xs">.mp4</span>
            </a>
            <button data-testid="share-link-btn" onClick={copyShare}
              className="btn-brutalist bg-transparent border-2 border-[#27272A] hover:border-white text-white font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center gap-3">
              <Copy className="w-5 h-5" /> Copiar link público
            </button>
            <button data-testid="youtube-btn" onClick={() => { window.open("https://studio.youtube.com/", "_blank"); toast.info("Baixe o MP4 e envie ao YouTube Studio"); }}
              className="btn-brutalist bg-transparent border-2 border-[#27272A] hover:border-white text-white font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center gap-3">
              <Youtube className="w-5 h-5" /> Publicar no YouTube
            </button>
            <button data-testid="rerender-all-btn" onClick={rerenderAll} disabled={rerendering}
              className="btn-brutalist bg-transparent border-2 border-[#27272A] hover:border-[#FACC15] text-gray-300 hover:text-[#FACC15] font-bold uppercase tracking-wider px-6 py-4 w-full flex items-center gap-3 disabled:opacity-50">
              <RefreshCw className={`w-5 h-5 ${rerendering ? "animate-spin" : ""}`} /> Re-renderizar tudo
            </button>
          </div>
        </div>
      )}

      {slides.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-3">
            <div className="text-xs uppercase tracking-widest text-gray-500 mb-3">Slides</div>
            <div className="space-y-2 max-h-[640px] overflow-y-auto pr-2">
              {slides.map((s, i) => (
                <button key={s.index} data-testid={`slide-thumb-${i}`} onClick={() => { setActive(i); setEditing(false); }}
                  className={`w-full text-left border-2 p-3 transition-colors ${i === active ? "border-[#FACC15] bg-[#121212]" : "border-[#27272A] bg-[#121212] hover:border-[#52525B]"}`}>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[10px] font-mono text-[#FACC15]">{String(i + 1).padStart(2, "0")}</span>
                    <span className="text-[10px] uppercase tracking-widest text-gray-500">Slide</span>
                  </div>
                  <div className="text-sm font-bold uppercase leading-tight line-clamp-2">{s.title}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-9">
            {activeSlide && (
              <div className="border-2 border-[#27272A] bg-[#121212]" data-testid="active-slide">
                {activeSlide.image_url ? (
                  <img src={`${BACKEND}${activeSlide.image_url}?t=${task.progress}`} alt={activeSlide.title}
                    className={`w-full ${aspect === "9:16" ? "aspect-[9/16] max-h-[520px] object-cover" : "aspect-video object-cover"} border-b border-[#27272A]`} />
                ) : (
                  <div className={`w-full ${aspect === "9:16" ? "aspect-[9/16]" : "aspect-video"} bg-[#0A0A0A] flex items-center justify-center border-b border-[#27272A]`}>
                    <span className="text-xs uppercase tracking-widest text-gray-600">renderizando…</span>
                  </div>
                )}
                <div className="p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="text-[10px] uppercase tracking-[0.3em] text-[#FACC15]">
                      Slide {String(active + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
                    </div>
                    <div className="flex items-center gap-2">
                      {!editing && (
                        <>
                          <button data-testid="edit-slide-btn" onClick={startEdit} className="text-xs uppercase tracking-widest text-gray-400 hover:text-[#FACC15] flex items-center gap-1 px-3 py-2 border border-[#27272A] hover:border-[#FACC15]">
                            <Edit3 className="w-3.5 h-3.5" /> Editar
                          </button>
                          <button data-testid="rerender-slide-btn" onClick={() => rerenderSlide(active)} disabled={rerendering}
                            className="text-xs uppercase tracking-widest text-gray-400 hover:text-[#FACC15] flex items-center gap-1 px-3 py-2 border border-[#27272A] hover:border-[#FACC15] disabled:opacity-50">
                            <RefreshCw className={`w-3.5 h-3.5 ${rerendering ? "animate-spin" : ""}`} /> Re-renderizar slide
                          </button>
                        </>
                      )}
                      {editing && (
                        <>
                          <button data-testid="save-slide-btn" onClick={saveEdit} className="text-xs uppercase tracking-widest bg-[#FACC15] text-black font-bold flex items-center gap-1 px-3 py-2">
                            <Save className="w-3.5 h-3.5" /> Salvar
                          </button>
                          <button data-testid="cancel-edit-btn" onClick={cancelEdit} className="text-xs uppercase tracking-widest text-gray-400 hover:text-white flex items-center gap-1 px-3 py-2 border border-[#27272A]">
                            <X className="w-3.5 h-3.5" /> Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {!editing && (
                    <>
                      <h2 className="font-display text-3xl uppercase mb-4 leading-tight">{activeSlide.title}</h2>
                      <ul className="space-y-2 mb-6">
                        {(activeSlide.bullets || []).map((b, i) => (
                          <li key={`${active}-${i}-${b.slice(0, 20)}`} className="flex gap-3 text-sm text-gray-300">
                            <span className="w-3 h-3 bg-[#FACC15] mt-1 shrink-0" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="border-t border-[#27272A] pt-4">
                        <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Narração</div>
                        <p className="text-sm text-gray-400 italic">{activeSlide.narration}</p>
                      </div>
                      <div className="border-t border-[#27272A] pt-4 mt-4">
                        <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Prompt da imagem</div>
                        <p className="text-xs text-gray-500 font-mono">{activeSlide.image_prompt}</p>
                      </div>
                    </>
                  )}

                  {editing && draft && (
                    <div className="space-y-4">
                      <div>
                        <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Título</div>
                        <input data-testid="edit-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                          className="w-full bg-[#0A0A0A] border-2 border-[#27272A] px-4 py-3 text-white font-mono focus:outline-none focus:border-[#FACC15]" />
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Tópicos (um por linha)</div>
                        <textarea data-testid="edit-bullets" rows={4} value={draft.bullets.join("\n")}
                          onChange={(e) => setDraft({ ...draft, bullets: e.target.value.split("\n") })}
                          className="w-full bg-[#0A0A0A] border-2 border-[#27272A] px-4 py-3 text-white font-mono focus:outline-none focus:border-[#FACC15] resize-none" />
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Narração</div>
                        <textarea data-testid="edit-narration" rows={3} value={draft.narration} onChange={(e) => setDraft({ ...draft, narration: e.target.value })}
                          className="w-full bg-[#0A0A0A] border-2 border-[#27272A] px-4 py-3 text-white font-mono focus:outline-none focus:border-[#FACC15] resize-none" />
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-widest text-gray-500 mb-1">Prompt da imagem</div>
                        <textarea data-testid="edit-image-prompt" rows={2} value={draft.image_prompt} onChange={(e) => setDraft({ ...draft, image_prompt: e.target.value })}
                          className="w-full bg-[#0A0A0A] border-2 border-[#27272A] px-4 py-3 text-white font-mono focus:outline-none focus:border-[#FACC15] resize-none" />
                      </div>
                      <div className="text-xs text-gray-500 font-mono">
                        Dica: após salvar, use &quot;Re-renderizar slide&quot; para aplicar as mudanças no vídeo.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
