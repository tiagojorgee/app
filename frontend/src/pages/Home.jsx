import { useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "sonner";
import { ArrowRight, Sparkles, Video, Download, Zap, Monitor, Smartphone } from "lucide-react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const VOICES = [
  { id: "nova", label: "Nova" },
  { id: "alloy", label: "Alloy" },
  { id: "shimmer", label: "Shimmer" },
  { id: "onyx", label: "Onyx" },
  { id: "fable", label: "Fable" },
];
const EXAMPLES = [
  "Explique o teorema de Pitágoras de forma simples",
  "Como funciona o cache da CPU?",
  "O que é buraco negro e por que ele é preto?",
  "Explique o modelo de negócio de SaaS em 5 slides",
];

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [voice, setVoice] = useState("nova");
  const [aspect, setAspect] = useState("16:9");
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  const submit = async () => {
    if (prompt.trim().length < 3) return toast.error("Escreva uma pergunta");
    setBusy(true);
    try {
      const { data } = await axios.post(`${API}/generate`, {
        prompt: prompt.trim(),
        voice,
        aspect_ratio: aspect,
        slide_count: count,
      });
      toast.success("Geração iniciada");
      nav(`/task/${data.task_id}`);
    } catch (e) {
      toast.error("Falha ao iniciar");
      setBusy(false);
    }
  };

  return (
    <div>
      <section className="max-w-7xl mx-auto px-6 lg:px-12 pt-16 pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-8">
            <div className="text-[#FACC15] text-xs uppercase tracking-[0.3em] mb-6 flex items-center gap-3">
              <span className="w-8 h-[2px] bg-[#FACC15]" /> AI Video Explainer Studio
            </div>
            <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl leading-[0.9] uppercase mb-8">
              Sua dúvida.<br />
              <span className="text-[#FACC15]">Vira</span> vídeo.<br />
              Em minutos.
            </h1>
            <p className="text-lg text-gray-400 max-w-2xl mb-10 leading-relaxed">
              Digite uma pergunta e o SlideCast gera slides com narração e exporta um MP4 pronto para publicar.
            </p>

            <div className="bg-[#121212] border-2 border-[#27272A] focus-within:border-[#FACC15] transition-colors">
              <textarea
                data-testid="prompt-input"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ex: Explique como funciona a fotossíntese..."
                rows={4}
                className="w-full bg-transparent p-6 text-lg text-white placeholder-gray-600 focus:outline-none resize-none font-mono"
                disabled={busy}
              />
              <div className="flex flex-wrap items-center gap-3 border-t border-[#27272A] p-4">
                <label className="flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-widest text-gray-500">Voz</span>
                  <select data-testid="voice-select" value={voice} onChange={(e) => setVoice(e.target.value)} disabled={busy}
                    className="bg-[#0A0A0A] border border-[#27272A] px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#FACC15]">
                    {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-widest text-gray-500">Slides</span>
                  <select data-testid="slide-count-select" value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={busy}
                    className="bg-[#0A0A0A] border border-[#27272A] px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#FACC15]">
                    <option value={3}>3</option>
                    <option value={5}>5</option>
                    <option value={8}>8</option>
                  </select>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-widest text-gray-500">Formato</span>
                  <div className="flex">
                    <button
                      data-testid="aspect-16-9"
                      type="button"
                      onClick={() => setAspect("16:9")}
                      className={`px-3 py-2 text-xs font-mono border ${aspect === "16:9" ? "border-[#FACC15] text-[#FACC15]" : "border-[#27272A] text-gray-400 hover:text-white"} flex items-center gap-2`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> 16:9
                    </button>
                    <button
                      data-testid="aspect-9-16"
                      type="button"
                      onClick={() => setAspect("9:16")}
                      className={`px-3 py-2 text-xs font-mono border -ml-[1px] ${aspect === "9:16" ? "border-[#FACC15] text-[#FACC15]" : "border-[#27272A] text-gray-400 hover:text-white"} flex items-center gap-2`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> 9:16
                    </button>
                  </div>
                </div>
                <button
                  data-testid="generate-btn"
                  onClick={submit}
                  disabled={busy}
                  className="btn-brutalist bg-[#FACC15] hover:bg-[#EAB308] text-black font-bold uppercase tracking-wider px-8 py-4 border-2 border-transparent disabled:opacity-50 flex items-center gap-3 ml-auto"
                >
                  {busy ? "Iniciando..." : "Gerar vídeo"} <ArrowRight className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="mt-8">
              <div className="text-xs uppercase tracking-widest text-gray-500 mb-3">Exemplos</div>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((ex, i) => (
                  <button key={ex} data-testid={`example-${i}`} onClick={() => setPrompt(ex)}
                    className="text-xs px-4 py-2 border border-[#27272A] text-gray-300 hover:border-[#FACC15] hover:text-[#FACC15] font-mono">
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <aside className="lg:col-span-4 space-y-4">
            {[
              { icon: Sparkles, label: "Roteiro IA", desc: "Claude Sonnet 4.5 escreve slides claros." },
              { icon: Video, label: "Narração natural", desc: "OpenAI TTS narra cada slide." },
              { icon: Download, label: "Exportação MP4", desc: "Baixe ou compartilhe o link." },
              { icon: Zap, label: "Formato Shorts", desc: "16:9 landscape ou 9:16 vertical." },
            ].map((f, i) => (
              <div key={f.label} className="bg-[#121212] border border-[#27272A] p-5 flex items-start gap-4 hover:border-[#52525B]">
                <div className="w-10 h-10 bg-[#0A0A0A] border border-[#27272A] flex items-center justify-center shrink-0">
                  <f.icon className="w-5 h-5 text-[#FACC15]" />
                </div>
                <div>
                  <div className="text-xs uppercase tracking-widest text-[#FACC15] mb-1">{f.label}</div>
                  <p className="text-sm text-gray-400 leading-relaxed">{f.desc}</p>
                </div>
              </div>
            ))}
          </aside>
        </div>
      </section>
    </div>
  );
}
