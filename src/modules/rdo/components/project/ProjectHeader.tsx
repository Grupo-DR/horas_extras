import React from 'react';
import { Pencil } from 'lucide-react';
import { Project } from '../../types';
import { rdoModelLabel } from '../../services/rdoModels';
import { splitProjectName } from '../../utils/projectSummary';
import { Badge, Button } from '../ui';

interface ProjectHeaderProps {
  project: Project;
  onEdit: (project: Project) => void;
}

/** Identificação da obra: código, contrato, regional, modelo de RDO e o botão de edição. */
export const ProjectHeader: React.FC<ProjectHeaderProps> = ({ project, onEdit }) => {
  const { code, detail } = splitProjectName(project.name);
  const usesCustomModel = !!project.rdoModel && project.rdoModel !== 'PADRAO';

  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">{code}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
          {detail && <span>{detail}</span>}
          {project.regional && <Badge>{project.regional}</Badge>}
          <Badge tone={usesCustomModel ? 'info' : 'neutral'}>RDO {rdoModelLabel(project.rdoModel)}</Badge>
        </div>
      </div>
      <Button icon={Pencil} onClick={() => onEdit(project)}>Editar obra</Button>
    </div>
  );
};
