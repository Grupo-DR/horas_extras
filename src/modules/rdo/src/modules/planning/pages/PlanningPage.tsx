import React from 'react';
import { useProjectStore } from '../../../stores/projectStore';
import { useTeamStore } from '../../../stores/teamStore';
import { useRdoStore } from '../../../stores/rdoStore';
import { useDailyPlans, useContractDataMap, usePlanningActions } from '../../../stores/planningStore';
import { PlanningTab } from '../../../../components/PlanningTab';

export const PlanningPage: React.FC = () => {
  const projects = useProjectStore((state) => state.projects);
  const teams = useTeamStore((state) => state.teams);
  const rdos = useRdoStore((state) => state.rdos);
  const dailyPlans = useDailyPlans();
  const contractDataMap = useContractDataMap();

  const { saveDailyPlans, saveContractData } = usePlanningActions();

  return (
    <PlanningTab
      projects={projects}
      teams={teams}
      rdos={rdos}
      dailyPlans={dailyPlans}
      onSave={saveDailyPlans}
      contractDataMap={contractDataMap}
      onSaveContractData={saveContractData}
    />
  );
};
