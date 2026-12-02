import React from 'react';
import { Project, RDOData, Team } from '../../types';
import { TeamList } from '../TeamList';
import { ProjectCalendar } from '../ProjectCalendar';

interface TeamsTabProps {
  project: Project;
  teams: Team[];
  rdos: RDOData[];
  onSelectTeam: (team: Team) => void;
  onEditTeam: (team: Team) => void;
  onDeleteTeam: (teamId: string, e: React.MouseEvent) => void;
  onCreateTeam: () => void;
  onOpenRdo: (rdo: RDOData, team: Team) => void;
}

/** Turmas da obra. Com turmas cadastradas, a lista fica estreita ao lado do calendário de RDOs. */
export const TeamsTab: React.FC<TeamsTabProps> = ({ project, teams, rdos, onOpenRdo, ...teamActions }) => {
  const hasTeams = teams.some(t => t.projectId === project.id);
  const teamList = (compact: boolean) => (
    <TeamList compact={compact} teams={teams} rdos={rdos} selectedProject={project} {...teamActions} />
  );

  if (!hasTeams) return teamList(false);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(420px,1fr)_minmax(0,1.35fr)]">
      <div className="min-w-0">{teamList(true)}</div>
      <ProjectCalendar project={project} teams={teams} rdos={rdos} onOpenRdo={onOpenRdo} />
    </div>
  );
};
