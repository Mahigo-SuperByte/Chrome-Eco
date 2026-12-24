import { useState } from 'react';
import { ExternalLink, Gamepad2, Play } from 'lucide-react';
import { extractScratchProjectId } from '../utils/mediaUtils';

interface FeaturedScratchProject {
  id: string;
  title: string;
  author: string;
  tag: string;
}

const VERIFIED_PROJECTS: FeaturedScratchProject[] = [
  { id: '60917032', title: 'Appel v1.4', author: 'griffpatch', tag: 'Platformer' },
  { id: '10128407', title: 'Paper Minecraft v11.7', author: 'griffpatch', tag: 'Sandbox 2D' },
  { id: '17783489', title: "Griffpatch's 3D Laser Tag v0.8", author: 'griffpatch', tag: '3D WebGL' },
  { id: '113321949', title: 'Scratch Emulator v0.23.3', author: 'Scratch Community', tag: 'Engine' },
];

interface ScratchHubViewProps {
  initialUrl: string;
  onLaunchProject: (projectId: string, title?: string) => void;
}

export function ScratchHubView({ initialUrl, onLaunchProject }: ScratchHubViewProps) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractScratchProjectId(input);
    if (!id) {
      setError('Enter a numeric Scratch project ID (like 60917032) or a scratch.mit.edu/projects/... URL.');
      return;
    }
    setError(null);
    onLaunchProject(id, `Scratch Project #${id}`);
  };

  return (
    <div className="h-full overflow-y-auto eco-scroll" style={{ backgroundColor: 'var(--canvas)' }}>
      <main className="max-w-[980px] mx-auto px-5 sm:px-8 py-9">
        <div
          className="rounded-2xl border p-6 sm:p-8"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-[600px]">
              <div
                className="inline-flex items-center gap-1.5 text-[12px] font-semibold"
                style={{ color: 'var(--accent-ink)' }}
              >
                <Gamepad2 className="w-4 h-4" aria-hidden="true" />
                <span>Scratch &amp; TurboWarp WebGL Player</span>
              </div>
              <h1 className="mt-2 text-[26px] font-bold tracking-[-0.02em]" style={{ color: 'var(--ink)' }}>
                Play Scratch projects with full WebGL support
              </h1>
              <p className="mt-2 text-[14.5px] leading-[1.6]" style={{ color: 'var(--ink-secondary)' }}>
                Scratch’s main site blocks embedded browsing, and standard TurboWarp pages refuse to run inside frames. Chrome Eco automatically launches every project using TurboWarp’s official{' '}
                <code className="font-mono text-[12.5px] px-1.5 py-0.5 rounded bg-[var(--surface-muted)]">
                  /embed
                </code>{' '}
                player for smooth 60fps WebGL gameplay.
              </p>
            </div>

            <a
              href={initialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold hover:bg-[var(--surface-subtle)] shrink-0"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--ink)' }}
            >
              Open scratch.mit.edu
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (error) setError(null);
              }}
              aria-label="Scratch project ID or URL"
              placeholder="Paste Scratch URL or project ID (e.g. 60917032)"
              className="flex-1 min-w-0 h-[44px] px-4 rounded-xl border text-[14px] outline-none focus:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--canvas)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 h-[44px] px-5 rounded-xl text-[13.5px] font-semibold text-white shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Play className="w-4 h-4 fill-white" aria-hidden="true" />
              Play in TurboWarp
            </button>
          </form>

          {error && (
            <p className="mt-2 text-[12.5px] text-red-700" role="alert">
              {error}
            </p>
          )}
        </div>

        <section className="mt-8" aria-label="Featured playable Scratch projects">
          <h2 className="text-[16px] font-semibold mb-4" style={{ color: 'var(--ink)' }}>
            Popular playable projects
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {VERIFIED_PROJECTS.map((proj) => (
              <button
                key={proj.id}
                type="button"
                onClick={() => onLaunchProject(proj.id, `${proj.title} — TurboWarp`)}
                className="group text-left rounded-xl border overflow-hidden transition-shadow hover:shadow-md flex flex-col"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="relative aspect-[4/3] w-full bg-[var(--surface-muted)] overflow-hidden">
                  <img
                    src={`https://trampoline.turbowarp.org/thumbnails/${proj.id}?width=480&height=360`}
                    alt={proj.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/25 transition-colors">
                    <span className="w-10 h-10 rounded-full bg-white/95 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow">
                      <Play className="w-4 h-4 fill-[#2d8a42] text-[#2d8a42] ml-0.5" aria-hidden="true" />
                    </span>
                  </span>
                </div>
                <div className="p-3">
                  <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
                    {proj.title}
                  </div>
                  <div className="mt-0.5 text-[11.5px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                    {proj.author} · {proj.tag}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
