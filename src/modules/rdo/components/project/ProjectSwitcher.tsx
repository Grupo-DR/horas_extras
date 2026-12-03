import React, { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Project } from '../../types';
import { clientOf, splitProjectName } from '../../utils/projectSummary';

interface ProjectSwitcherProps {
  projects: Project[];
  selectedId: string;
  onSelect: (project: Project) => void;
  onBackToList: () => void;
}

/**
 * Barra com todas as obras, no topo da tela da obra: um clique troca a obra e mantém a aba aberta.
 * Mesma ordem da lista de obras (centro de custo).
 */
export const ProjectSwitcher: React.FC<ProjectSwitcherProps> = ({ projects, selectedId, onSelect, onBackToList }) => {
  const items = useMemo(
    () =>
      projects
        .map(p => ({ project: p, code: splitProjectName(p.name).code, client: clientOf(p) }))
        .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true })),
    [projects]
  );

  // Com muitas obras a barra rola: mantém a obra aberta à vista.
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedId]);

  return (
    <nav aria-label="Obras" className="mb-4 flex items-center gap-2">
      <button
        type="button"
        onClick={onBackToList}
        title="Voltar para a lista de obras"
        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-sm text-slate-500 transition hover:bg-slate-100 hover:text-[#0b1d4f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/30"
      >
        <ChevronLeft className="h-4 w-4" />
        Obras
      </button>
      <span className="h-6 w-px shrink-0 bg-slate-200" aria-hidden="true" />
      <div className="flex min-w-0 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
        {items.map(({ project, code, client }) => {
          const active = project.id === selectedId;
          return (
            <button
              key={project.id}
              ref={active ? activeRef : undefined}
              type="button"
              onClick={() => !active && onSelect(project)}
              aria-current={active ? 'page' : undefined}
              title={project.name}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/30 ${
                active
                  ? 'border-[#0b1d4f] bg-[#0b1d4f] font-semibold text-white'
                  : 'border-slate-200 bg-white font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              {code}
              {client && <span className={`text-xs font-normal ${active ? 'text-white/70' : 'text-slate-400'}`}>{client}</span>}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
