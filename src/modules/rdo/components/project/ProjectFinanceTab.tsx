import React, { useState } from 'react';
import { ContractData, Project } from '../../types';
import { ContractDataTab } from '../ContractDataTab';
import { ContractAnalysisTab } from '../ContractAnalysisTab';
import { PageHeader } from '../ui';

interface ProjectFinanceTabProps {
  project: Project;
  contractData: ContractData | null;
  onSave: (data: ContractData) => Promise<void>;
}

type FinanceView = 'DATA' | 'ANALYSIS';

const VIEWS: { id: FinanceView; label: string }[] = [
  { id: 'DATA', label: 'Dados financeiros' },
  { id: 'ANALYSIS', label: 'Análise' },
];

/**
 * Financeiro da obra: valor e prazo do contrato, aditivos e os períodos de medição com budget,
 * forecast e medido (base do Planejamento diário), além da análise budget × forecast × medido.
 */
export const ProjectFinanceTab: React.FC<ProjectFinanceTabProps> = ({ project, contractData, onSave }) => {
  const [view, setView] = useState<FinanceView>('DATA');

  return (
    <>
      <PageHeader
        title="Financeiro da obra"
        subtitle="Contrato, aditivos e períodos com budget, forecast e medido. Os períodos alimentam o Planejamento diário."
        actions={
          <div className="inline-flex rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Visão do financeiro">
            {VIEWS.map(v => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => setView(v.id)}
                className={`rounded-md px-3 py-1.5 text-sm transition ${
                  view === v.id ? 'bg-white font-medium text-[#0b1d4f] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        }
      />
      {view === 'DATA'
        ? <ContractDataTab project={project} contractData={contractData} onSave={onSave} />
        : <ContractAnalysisTab project={project} contractData={contractData} />}
    </>
  );
};
