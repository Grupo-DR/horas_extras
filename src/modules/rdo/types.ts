export type MainMenu = 'DASHBOARD' | 'INDICATORS' | 'PROJECTS' | 'CONTRACT_INTELLIGENCE' | 'PLANNING' | 'INSURANCE' | 'PARAMETERS';

/**
 * Valor de planejamento inserido pelo engenheiro para uma equipe em uma data específica.
 * Esses valores alimentam as colunas "Planejado Mês", "Planejado Período" e "Projetado"
 * no Painel Geral.
 */
export interface DailyPlan {
  id: string;          // UUID — "<projectId>_<teamId>_<date>"
  projectId: string;   // ID da obra (CC)
  teamId: string;      // ID da equipe
  date: string;        // "YYYY-MM-DD"
  value: number;       // Valor planejado em R$
  updatedAt: string;
}

// ─── Contract Data Types ───────────────────────────────────────────────────────

/** Tipos de aditivo contratual */
/** SUPPRESSION: supressão de valor (gravada com addedValue negativo). */
export type AddendumType = 'TIME' | 'VALUE' | 'TIME_AND_VALUE' | 'SUPPRESSION';

/** Representa um aditivo contratual (prazo, valor ou ambos) */
export interface ContractAddendum {
  id: string;
  type: AddendumType;
  description: string;
  addedDays?: number;    // Dias adicionados (aditivos de tempo)
  addedValue?: number;   // Valor adicional em R$ (aditivos de valor; negativo na supressão)
  approvedAt: string;    // "YYYY-MM-DD" — data de assinatura
  /** Número do termo aditivo (ex.: "TA 01"). */
  number?: string;
  /** Nova data de término definida pelo aditivo de prazo ("YYYY-MM-DD"). */
  newEndDate?: string;
  createdAt: string;
}

/** Período customizado de medição (substitui o conceito de mês calendário fixo) */
export interface MonthlyBudgetEntry {
  id: string;        // UUID
  name: string;      // Nome customizado do período (ex: "Medição 01 - Junho")
  startDate: string; // Data inicial "YYYY-MM-DD"
  endDate: string;   // Data final "YYYY-MM-DD"
  monthKey?: string; // Legacy: mantido apenas para migração de dados antigos
  budget: number;
  forecast: number;
  measured: number;
  /** Observação da medição (aba Saldo de contratos). */
  notes?: string;
  teamAllocations?: { teamId: string; budgetPct: number; forecastPct: number; budgetValue?: number; forecastValue?: number }[];
  /** Só na tela (não é gravado): budget/forecast vieram do Financeiro (BigQuery), não do digitado. */
  planSource?: { budget: boolean; forecast: boolean };
}

/** Dados financeiros e contratuais de uma obra */
export interface ContractData {
  projectId: string;
  /** Número do contrato com o cliente (ex.: "CW58778"). */
  contractNumber?: string;
  contractValue: number;         // Valor original do contrato
  contractStartDate: string;     // "YYYY-MM-DD"
  contractEndDate: string;       // "YYYY-MM-DD" — término original
  monthlyEntries: MonthlyBudgetEntry[];
  addenda: ContractAddendum[];
  updatedAt: string;
}


export interface Project {
  id: string;
  name: string;
  location?: string;
  client?: string;
  startDate?: string;
  endDate?: string;
  status?: 'ACTIVE' | 'COMPLETED' | 'ON_HOLD';
  contractValue?: number;
  regional?: string;
  /** Modelo de RDO que a obra usa (define como a IA lê o documento). Ausente = padrão. */
  rdoModel?: RdoModelId;
  createdAt: string;
  address?: string;
  services: ServiceItem[];
  /** Versões da tabela de preços hidratadas em memória (persistidas em `construction_price_table_versions`). */
  priceTableVersions?: PriceTableVersion[];
  /** Resumo leve da última versão importada (persistido em `construction_projects`). */
  latestPriceTableMeta?: PriceTableVersionSummary;
  /** Quantidade total de versões da tabela de preços registradas na obra. */
  priceTableVersionCount?: number;
  /** Hotéis e casas (alojamentos) usados pela obra. */
  accommodations?: Accommodation[];
  /** Equipamentos cadastrados na obra (próprios ou locados), com período e valor. */
  equipmentAssets?: ProjectEquipment[];
  /** Custos de Adm Local, Canteiro de Obras e Frente Avançada (aluguéis, serviços, itens). */
  costItems?: ProjectCostItem[];
}

/** Grupo do custo: cada um é uma aba na tela da obra. */
export type CostItemCategory = 'ADM_LOCAL' | 'CANTEIRO' | 'FRENTE_AVANCADA';

export interface ProjectCostItem {
  id: string;
  category: CostItemCategory;
  /** O que é: aluguel de container escritório, rádio digital, internet, ar-condicionado... */
  item: string;
  supplier: string;
  /** Prazo: "AAAA-MM-DD"; fim vazio = em andamento. */
  startDate: string;
  endDate?: string;
  value: number;
  valueBasis: EquipmentValueBasis;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

/** Valor do equipamento: por mês (multiplica pelos meses do período) ou fechado para o período todo. */
export type EquipmentValueBasis = 'MENSAL' | 'TOTAL';

export interface ProjectEquipment {
  id: string;
  /** Tipo do equipamento (ex.: Caminhão munck, Escavadeira). */
  type: string;
  /** Código de identificação (placa, patrimônio, frota). */
  code: string;
  /** "AAAA-MM-DD". */
  startDate: string;
  /** "AAAA-MM-DD"; vazio = ainda na obra. */
  endDate?: string;
  value: number;
  valueBasis: EquipmentValueBasis;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

/** Hotel ou casa alugada para alojar a equipe da obra. */
export type AccommodationType = 'HOTEL' | 'CASA';
/** Contrato por período (valor mensal) ou por quantidade de diárias. */
export type AccommodationBilling = 'CONTRATO' | 'DIARIAS';

export interface Accommodation {
  id: string;
  type: AccommodationType;
  name: string;
  address: string;
  people: number;
  billing: AccommodationBilling;
  /** CONTRATO: início e término ("AAAA-MM-DD") e valor mensal. */
  startDate?: string;
  endDate?: string;
  monthlyValue?: number;
  /** DIARIAS: quantidade de diárias e valor de cada diária. */
  stays?: number;
  dailyValue?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceItem {
  code: string;
  scope: string;
  unit: string;
  value: number;
  startDate?: string;
  endDate?: string;
}

/** Origem/motivo de uma versão da tabela de preços da obra. */
export type PriceTableOriginType = 'ORIGINAL' | 'ADITIVO' | 'RENOVACAO' | 'REAJUSTE' | 'LEGADO';

/** Regra aplicada no upload quando já existia tabela na obra. */
export type PriceTableApplyMode = 'FROM_PERIOD' | 'ALL_HISTORY';

/** Estado de vigência da versão: ativa na linha do tempo ou substituída. */
export type PriceTableVersionStatus = 'ACTIVE' | 'SUPERSEDED';

export interface PriceTableActor {
  uid: string;
  name: string;
  email: string;
}

/** Item enxuto dentro de uma versão da tabela de preços (a vigência pertence à versão). */
export interface PriceTableServiceItem {
  code: string;
  scope: string;
  unit: string;
  value: number;
}

/** Resumo leve de uma versão da tabela de preços (usado no cabeçalho da obra e em listas). */
export interface PriceTableVersionSummary {
  id: string;
  versionNumber: number;
  originType: PriceTableOriginType;
  referenceNote?: string;
  fileName: string;
  source: string;
  applyMode: PriceTableApplyMode;
  /** Vigência informada originalmente no upload ("AAAA-MM-DD"); preservada para auditoria. */
  importedStartDate?: string;
  importedEndDate?: string;
  /** Vigência efetiva após eventuais recortes por conflito ("AAAA-MM-DD"). */
  effectiveStartDate?: string;
  effectiveEndDate?: string;
  status: PriceTableVersionStatus;
  importedAt: string;
  importedBy: PriceTableActor;
  itemCount: number;
}

/** Versão completa da tabela de preços (coleção `construction_price_table_versions`). */
export interface PriceTableVersion extends PriceTableVersionSummary {
  projectId: string;
  supersededAt?: string;
  supersededByVersionId?: string;
  items: PriceTableServiceItem[];
}

export interface Team {
  id: string;
  projectId: string;
  name: string;
  leader?: string;
  membersCount?: number;
  budgetValue?: number;
  forecastValue?: number;
  budgetPct?: number;
  forecastPct?: number;
  createdAt: string;
}

export interface Workforce {
  role: string;
  count: number;
  totalHours?: number;
}

export interface WorkerGroup {
  role: string;
  count: number;
  totalHours?: number;
}

export interface Equipment {
  name: string;
  count: number;
  hoursOperated?: number;
}

export interface Activity {
  description: string;
  status: 'DONE' | 'IN_PROGRESS' | 'PENDING' | string;
  code?: string;
  quantity?: number;
  progress?: number;
}

export interface Occurrence {
  type?: string;
  category?: string;
  eligibility?: string;
  description: string;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  impactTimeMinutes?: number;
}

/** Item do cadastro de classificações de ocorrência (aba Parâmetros). */
export interface OccurrenceClassification {
  id: string;
  name: string;
}

/** Documento construction_parameters/occurrence_classifications. */
export interface OccurrenceClassificationsDoc {
  items: OccurrenceClassification[];
  updatedAt: string;
  updatedBy: string;
}

// --- Seguros (aba Seguros) ---

/** Endosso da apólice: prorrogação de prazo e/ou prêmio adicional. */
export interface InsuranceEndorsement {
  id: string;
  /** Novo fim de vigência (YYYY-MM-DD); vazio = endosso só de valor. */
  newEndDate?: string;
  premium: number;
  notes?: string;
}

export interface InsuranceContact {
  name: string;
  email: string;
  phone: string;
}

/** Apólice de um contrato (Risco Engenharia, RC Obras, Garantia...). */
export interface InsurancePolicy {
  id: string;
  type: string;
  broker: string;
  contact: InsuranceContact;
  /** Fração do valor do contrato (0,1 = 10%); null quando não informado. */
  percentage: number | null;
  insurer: string;
  policyNumber: string;
  /** Vigência original (YYYY-MM-DD). */
  startDate: string;
  endDate: string;
  premium: number;
  endorsements: InsuranceEndorsement[];
}

export interface InsuranceContract {
  id: string;
  contract: string;
  client: string;
  object: string;
  contractValue: number;
  /** Orçado para seguros no contrato. */
  budget: number;
  policies: InsurancePolicy[];
}

/** Documento construction_insurance/portfolio. */
export interface InsurancePortfolioDoc {
  contracts: InsuranceContract[];
  updatedAt: string;
  updatedBy: string;
}

// Typo fallback for older components
export type Occurence = Occurrence;

export interface RDOData {
  id: string;
  projectId?: string;
  teamId: string;
  date: string;
  reportNumber?: string;
  shift?: 'DAY' | 'NIGHT';
  weather?: string;
  weatherMorning?: string;
  weatherAfternoon?: string;
  rainIndexMm?: number;
  workforce: Workforce[];
  equipment: Equipment[];
  activities: Activity[];
  occurrences: Occurrence[];
  notes?: string;
  comments?: string;
  contractNumber?: string;
  processedAt?: string;
  synced?: boolean;
  tokenUsage?: number;
  /** Modelo usado na leitura do documento. */
  rdoModel?: RdoModelId;
  /** Dados completos do RDO Vale (Projeto Novas Ferrovias), além do resumo acima. */
  vale?: ValeRdoDetail;
}

// --- Curva S (planejamento semanal da obra) ---

/** Valores por semana; a chave é a segunda-feira da semana ("AAAA-MM-DD"). */
export type SCurveWeekly = Record<string, number>;

/** Série física (% por semana, em pontos percentuais) e financeira (R$ por semana). */
export interface SCurveSeries {
  fisico: SCurveWeekly;
  financeiro: SCurveWeekly;
}

/** Linha de base: LB0 é a original; revisões viram LB1, LB2... */
export interface SCurveBaseline extends SCurveSeries {
  id: string;
  name: string;
  createdAt: string;
}

/** Curva S de uma obra (coleção construction_s_curves, Document ID = projectId). */
export interface SCurveDoc {
  projectId: string;
  /** Segunda-feira da primeira semana ("AAAA-MM-DD"). */
  startWeek: string;
  weekCount: number;
  baselines: SCurveBaseline[];
  realizado: SCurveSeries;
  tendencia: SCurveSeries;
  updatedAt: string;
}

// --- Modelos de RDO ---

export type RdoModelId = 'PADRAO' | 'VALE_NOVAS_FERROVIAS';

export interface ValeShiftCount {
  contratado: number;
  manhaOperacao: number;
  manhaFiscalizado: number;
  tardeOperacao: number;
  tardeFiscalizado: number;
  noiteOperacao: number;
  noiteFiscalizado: number;
}

export interface ValeResourceRow extends ValeShiftCount {
  nome: string;
  frenteObra: string;
  classificacao: 'DIRETO' | 'INDIRETO' | string;
}

export interface ValeActivity {
  frenteObra: string;
  area: string;
  subArea: string;
  descricao: string;
  servico: string;
  lado: string;
  kmInicial: string;
  kmFinal: string;
  quantidade: number | null;
  unidade: string;
  codigoServico?: string;
  confiancaCodigo: 'ALTA' | 'MEDIA' | 'BAIXA' | string;
  /** Código ausente, fora da PQ ou de baixa confiança: conferir antes de medir. */
  revisar: boolean;
}

export interface ValeRdoDetail {
  numeroPedido: string;
  status: string;
  condicaoArea: 'OPERAVEL' | 'PARCIAL' | 'INOPERAVEL' | string;
  horasTrabalhadas: { segundaAQuinta: string; sexta: string; sabado: string; domingo: string };
  /** Horas da jornada usadas para mão de obra e equipamentos (jornada do dia menos 1 h de intervalo). */
  horasDia: number;
  clima: { manha: string; tarde: string; noite: string };
  pluviometria: { manha: number; tarde: number; noite: number };
  prazos: {
    contratualDias: number | null;
    decorridoDias: number | null;
    faltanteDias: number | null;
    prorrogadoDias: number | null;
    inicioPrevisto: string;
    terminoPrevisto: string;
  };
  atividades: ValeActivity[];
  maoDeObra: ValeResourceRow[];
  equipamentos: ValeResourceRow[];
  comentarios: { data: string; area: string; usuario: string; comentario: string }[];
  assinaturas: { area: string; usuario: string; data: string }[];
}

// --- Histogram Analysis Types ---

export type HistogramCategory =
  | 'MAO_OBRA_DIRETA'
  | 'MAO_OBRA_INDIRETA'
  | 'EQUIPAMENTOS';

export type HistogramStatus =
  | 'OK'
  | 'ABAIXO'
  | 'ACIMA'
  | 'NAO_PLANEJADO'
  | 'SEM_APONTAMENTO';

export type HistogramSource =
  | 'RDO_GENERATED'
  | 'MANUAL'
  | 'COMMERCIAL_IMPORT';

export type HistogramSourceGroup =
  | 'WORKFORCE'
  | 'EQUIPMENT'
  | 'MANUAL';

export interface HistogramMonthlyPlan {
  monthKey: string;
  monthLabel: string;
  quantity: number;
}

export interface HistogramItem {
  id: string;
  projectId: string;
  category: HistogramCategory;
  sourceGroup?: HistogramSourceGroup;
  name: string;
  normalizedName: string;
  peakQty: number;
  monthlyPlan: HistogramMonthlyPlan[];
  source?: HistogramSource;
}

export interface HistogramAnalysisRow {
  itemName: string;
  normalizedName: string;
  category: HistogramCategory;
  peakQty: number;
  plannedQty: number;
  actualQty: number;
  deviationQty: number;
  deviationPercent: number;
  status: HistogramStatus;
}

export interface HistogramAnalysisSummary {
  totalItems: number;
  okItems: number;
  belowItems: number;
  aboveItems: number;
  notPlannedItems: number;
  missingItems: number;
  adherencePercent: number;
  directLaborAdherencePercent: number;
  indirectLaborAdherencePercent: number;
  equipmentAdherencePercent: number;
}
