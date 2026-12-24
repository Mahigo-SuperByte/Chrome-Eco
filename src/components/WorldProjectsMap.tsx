import { useMemo, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import worldAtlas from 'world-atlas/countries-110m.json';
import { MapPin } from 'lucide-react';
import { ACTIVE_COUNTRY_CODES, REFORESTATION_PROJECTS } from '../data/ecoData';
import type { ReforestationProject } from '../types';
import { formatNumber } from '../utils/ecoEngine';

interface WorldProjectsMapProps {
  selectedProjectId?: string | null;
  onSelectProject?: (project: ReforestationProject) => void;
  compact?: boolean;
}

export function WorldProjectsMap({
  selectedProjectId,
  onSelectProject,
  compact = false,
}: WorldProjectsMapProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const width = 560;
  const height = 270;

  const { countries, pathGenerator, projection } = useMemo(() => {
    const topology = worldAtlas as unknown as Topology<{
      countries: GeometryCollection;
    }>;
    const geoJson = feature(topology, topology.objects.countries);
    const filteredFeatures = geoJson.features.filter((f) => String(f.id) !== '010'); // exclude Antarctica for tighter visual balance like reference
    const proj = geoNaturalEarth1().fitExtent(
      [
        [10, 6],
        [width - 10, height - 6],
      ],
      {
        type: 'FeatureCollection',
        features: filteredFeatures,
      },
    );
    const pathGen = geoPath().projection(proj);
    return {
      countries: filteredFeatures,
      pathGenerator: pathGen,
      projection: proj,
    };
  }, []);

  const activeProject =
    REFORESTATION_PROJECTS.find((p) => p.id === (hoveredId ?? selectedProjectId)) ?? null;

  return (
    <div className="relative w-full">
      <div className="relative w-full overflow-hidden rounded-xl bg-transparent">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Global map of active Chrome Eco reforestation projects"
          className={`w-full h-auto block ${compact ? 'max-h-[195px]' : 'max-h-[260px]'}`}
        >
          <g>
            {countries.map((country, idx) => {
              const idStr = country.id != null ? String(country.id).padStart(3, '0') : '';
              const isHighlighted = Boolean(idStr && ACTIVE_COUNTRY_CODES[idStr]);
              const d = pathGenerator(country) ?? '';
              return (
                <path
                  key={`${idStr || 'region'}-${idx}`}
                  d={d}
                  fill={isHighlighted ? 'var(--map-land-alt)' : 'var(--map-land)'}
                  stroke="var(--map-stroke)"
                  strokeWidth={0.75}
                  className="transition-colors duration-150"
                />
              );
            })}
          </g>

          <g>
            {REFORESTATION_PROJECTS.map((project) => {
              const projected = projection(project.coordinates);
              if (!projected) return null;
              const [cx, cy] = projected;
              const isSelected = project.id === (hoveredId ?? selectedProjectId);

              return (
                <g
                  key={project.id}
                  transform={`translate(${cx}, ${cy})`}
                  className="cursor-pointer focus:outline-none"
                  role="button"
                  tabIndex={0}
                  aria-label={`${project.name} in ${project.country}, ${project.yourTrees} of your trees planted`}
                  onMouseEnter={() => setHoveredId(project.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(project.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => onSelectProject?.(project)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectProject?.(project);
                    }
                  }}
                >
                  {/* Pin halo */}
                  <circle
                    r={isSelected ? 13 : 9}
                    fill="var(--accent-bright)"
                    opacity={isSelected ? 0.3 : 0.18}
                  />
                  {/* Map teardrop pin */}
                  <g transform={isSelected ? 'scale(1.18) translate(0, -14)' : 'translate(0, -14)'}>
                    <path
                      d="M0 0C-5.2 0-9.4 4.1-9.4 9.2C-9.4 15.6 0 23.5 0 23.5C0 23.5 9.4 15.6 9.4 9.2C9.4 4.1 5.2 0 0 0Z"
                      fill="var(--accent)"
                      stroke="#ffffff"
                      strokeWidth={1.6}
                    />
                    <circle cx={0} cy={9.1} r={3.2} fill="#ffffff" />
                  </g>
                </g>
              );
            })}
          </g>
        </svg>

        {activeProject && (
          <div
            className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs animate-gentle-rise"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
          >
            <div className="min-w-0">
              <div className="font-semibold truncate">{activeProject.name}</div>
              <div className="truncate" style={{ color: 'var(--ink-muted)' }}>
                {activeProject.country} · {activeProject.verifier}
              </div>
            </div>
            <div className="text-right shrink-0 tabular-nums">
              <div className="font-semibold" style={{ color: 'var(--accent-ink)' }}>
                {formatNumber(activeProject.yourTrees)} trees
              </div>
              <div style={{ color: 'var(--ink-muted)' }}>
                {formatNumber(activeProject.hectaresRestored)} ha restored
              </div>
            </div>
          </div>
        )}
      </div>

      {!activeProject && (
        <div
          className="mt-2 flex items-center justify-center gap-1.5 text-xs"
          style={{ color: 'var(--ink-muted)' }}
        >
          <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span>Active planting sites · Select a pin for project receipts</span>
        </div>
      )}
    </div>
  );
}
