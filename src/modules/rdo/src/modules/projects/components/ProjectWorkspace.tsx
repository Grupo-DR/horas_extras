import React from 'react';
import { toast } from 'sonner';
import { Project, RDOData, Team } from '../../../../types';
import { ProjectTab, isCostItemTab } from '../../../constants/projectTabs';
import { ImportPriceTableVersionInput, useProjectActions } from '../../../stores/projectStore';
import { useTeamActions, useTeamStore } from '../../../stores/teamStore';
import { useRdoStore } from '../../../stores/rdoStore';
import { useUiActions, useUiState } from '../../../stores/uiStore';
import { useContractDataMap, usePlanningActions } from '../../../stores/planningStore';
import { ProjectHeader } from '../../../../components/project/ProjectHeader';
import { ProjectTabBar } from '../../../../components/project/ProjectTabBar';
import { TeamsTab } from '../../../../components/project/TeamsTab';
import { PriceTableTab } from '../../../../components/project/PriceTableTab';
import { ProjectFinanceTab } from '../../../../components/project/ProjectFinanceTab';
import { AccommodationsTab } from '../../../../components/AccommodationsTab';
import { EquipmentTab } from '../../../../components/EquipmentTab';
import { CostItemsTab } from '../../../../components/CostItemsTab';
import { ContractBalanceTab } from '../../../../components/ContractBalanceTab';
import { SCurveTab } from '../../../../components/SCurveTab';

interface ProjectWorkspaceProps {
  project: Project;
  onSelectTeam: (team: Team) => void;
  onOpenRdo: (rdo: RDOData, team: Team) => void;
}

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/** Tela da obra: cabeçalho, abas e o conteúdo da aba ativa. */
export const ProjectWorkspace: React.FC<ProjectWorkspaceProps> = ({ project, onSelectTeam, onOpenRdo }) => {
  const teams = useTeamStore(state => state.teams);
  const rdos = useRdoStore(state => state.rdos);
  const contractDataMap = useContractDataMap();
  const { projectTab } = useUiState();
  const { setProjectTab, openCreateModal, openEditModal } = useUiActions();
  const { importPriceTableVersion, saveAccommodations, saveEquipmentAssets, saveCostItems } = useProjectActions();
  const { deleteTeam } = useTeamActions();
  const { saveContractData } = usePlanningActions();

  const teamCount = teams.filter(t => t.projectId === project.id).length;
  const contractData = contractDataMap[project.id] ?? null;

  const uploadPriceTable = async (input: ImportPriceTableVersionInput) => {
    try {
      const r = await importPriceTableVersion(input);
      const adjusted = r.adjustedVersions ? ` ${r.adjustedVersions} versão(ões) anterior(es) atualizada(s).` : '';
      toast.success(`Tabela v${r.versionNumber} importada (${r.source}): ${r.imported} serviço(s).${adjusted}`);
    } catch (err) {
      toast.error(`Erro ao importar a tabela: ${errorMessage(err, 'verifique o formato.')}`);
      throw err;
    }
  };

  const confirmDeleteTeam = async (teamId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Tem certeza? Isso apagará todos os RDOs desta turma.')) return;
    try {
      await deleteTeam(teamId);
    } catch (err) {
      toast.error(`Erro ao excluir a turma: ${errorMessage(err, 'tente de novo.')}`);
    }
  };

  const renderTab = (tab: ProjectTab): React.ReactNode => {
    if (isCostItemTab(tab)) {
      return <CostItemsTab key={tab} project={project} category={tab} onSave={saveCostItems} />;
    }
    switch (tab) {
      case 'TEAMS':
        return (
          <TeamsTab
            project={project}
            teams={teams}
            rdos={rdos}
            onSelectTeam={onSelectTeam}
            onEditTeam={team => openEditModal(team, 'TEAM')}
            onDeleteTeam={confirmDeleteTeam}
            onCreateTeam={openCreateModal}
            onOpenRdo={onOpenRdo}
          />
        );
      case 'SERVICES':
        return <PriceTableTab project={project} onImportVersion={uploadPriceTable} />;
      case 'LODGING':
        return <AccommodationsTab project={project} onSave={saveAccommodations} />;
      case 'EQUIPMENT':
        return <EquipmentTab project={project} teams={teams} rdos={rdos} onSave={saveEquipmentAssets} />;
      case 'CONTRACT_BALANCE':
        return <ContractBalanceTab project={project} contractData={contractData} onSave={saveContractData} />;
      case 'FINANCE':
        return <ProjectFinanceTab project={project} contractData={contractData} onSave={saveContractData} />;
      case 'S_CURVE':
        return <SCurveTab project={project} />;
      default: {
        const unhandled: never = tab;
        return unhandled;
      }
    }
  };

  return (
    <>
      <ProjectHeader project={project} onEdit={p => openEditModal(p, 'PROJECT')} />
      <ProjectTabBar project={project} context={{ teamCount }} active={projectTab} onChange={setProjectTab} />
      {renderTab(projectTab)}
    </>
  );
};
