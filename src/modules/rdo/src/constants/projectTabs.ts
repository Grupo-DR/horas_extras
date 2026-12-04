/**
 * Abas da tela da obra (Minhas Obras > obra). Fonte única da ordem, dos nomes e dos contadores:
 * a barra de abas e o roteamento do conteúdo partem daqui.
 */
import { CostItemCategory, Project } from '../../types';
import { getProjectPriceTableItemCount } from '../../utils/priceTableVersioning';

export type ProjectTab =
  | 'TEAMS'
  | 'SERVICES'
  | 'LODGING'
  | 'EQUIPMENT'
  | CostItemCategory
  | 'CONTRACT_BALANCE'
  | 'FINANCE'
  | 'S_CURVE';

export interface ProjectTabContext {
  teamCount: number;
}

export interface ProjectTabDefinition {
  id: ProjectTab;
  label: string;
  /** Quantidade exibida ao lado do nome; sem a função, a aba não mostra contador. */
  count?: (project: Project, context: ProjectTabContext) => number;
}

export const COST_CATEGORY_LABELS: Record<CostItemCategory, string> = {
  ADM_LOCAL: 'Adm Local',
  CANTEIRO: 'Canteiro de Obras',
  FRENTE_AVANCADA: 'Frente Avançada',
};

const countCostItems = (category: CostItemCategory) => (project: Project) =>
  project.costItems?.filter(item => item.category === category).length ?? 0;

export const PROJECT_TABS: readonly ProjectTabDefinition[] = [
  { id: 'TEAMS', label: 'Turmas', count: (_, { teamCount }) => teamCount },
  { id: 'SERVICES', label: 'Tabela de preços', count: project => getProjectPriceTableItemCount(project) },
  { id: 'LODGING', label: 'Alojamentos', count: project => project.accommodations?.length ?? 0 },
  { id: 'EQUIPMENT', label: 'Equipamentos', count: project => project.equipmentAssets?.length ?? 0 },
  { id: 'ADM_LOCAL', label: COST_CATEGORY_LABELS.ADM_LOCAL, count: countCostItems('ADM_LOCAL') },
  { id: 'CANTEIRO', label: COST_CATEGORY_LABELS.CANTEIRO, count: countCostItems('CANTEIRO') },
  { id: 'FRENTE_AVANCADA', label: COST_CATEGORY_LABELS.FRENTE_AVANCADA, count: countCostItems('FRENTE_AVANCADA') },
  { id: 'CONTRACT_BALANCE', label: 'Saldo de contratos' },
  { id: 'FINANCE', label: 'Financeiro da obra' },
  { id: 'S_CURVE', label: 'Curva S' },
];

export const isCostItemTab = (tab: ProjectTab): tab is CostItemCategory => tab in COST_CATEGORY_LABELS;
