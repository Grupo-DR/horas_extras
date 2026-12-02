import React from 'react';
import { Project } from '../../types';
import { PROJECT_TABS, ProjectTab, ProjectTabContext } from '../../src/constants/projectTabs';

interface ProjectTabBarProps {
  project: Project;
  context: ProjectTabContext;
  active: ProjectTab;
  onChange: (tab: ProjectTab) => void;
}

/** Barra de abas da obra. Em telas estreitas rola para o lado em vez de quebrar a linha. */
export const ProjectTabBar: React.FC<ProjectTabBarProps> = ({ project, context, active, onChange }) => (
  <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist" aria-label="Seções da obra">
    {PROJECT_TABS.map(tab => {
      const isActive = tab.id === active;
      const count = tab.count?.(project, context);
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={isActive}
          onClick={() => onChange(tab.id)}
          className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition ${
            isActive ? 'border-[#0b1d4f] font-semibold text-[#0b1d4f]' : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          {tab.label}
          {count !== undefined && (
            <span className={`rounded-full px-1.5 text-xs tabular-nums ${isActive ? 'bg-[#0b1d4f] text-white' : 'bg-slate-100 text-slate-500'}`}>
              {count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);
