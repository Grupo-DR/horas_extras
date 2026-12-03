/**
 * Regras da aba Seguros: vigência efetiva (com endossos), alerta de vencimento, prêmios,
 * orçado × realizado por contrato e leitura da planilha de importação. Funções puras.
 */
import { InsuranceContract, InsuranceEndorsement, InsurancePolicy } from '../types';
import { parseExcelDate } from '../utils';

// ─── Vigência e alerta ───────────────────────────────────────────────────────

/** Alerta: vencida; vence em até 30 dias; em até 60 dias; vigente. */
export type ExpiryLevel = 'EXPIRED' | 'CRITICAL' | 'WARNING' | 'OK';

export const EXPIRY_DAYS = { critical: 30, warning: 60 } as const;

const LEVEL_ORDER: Record<ExpiryLevel, number> = { EXPIRED: 0, CRITICAL: 1, WARNING: 2, OK: 3 };

export const todayIso = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Dias de `from` até `to` (datas YYYY-MM-DD, sem hora). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) -
    Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);

/** Fim de vigência valendo hoje: o mais tardio entre a apólice e os endossos que prorrogaram. */
export const effectiveEndDate = (policy: InsurancePolicy): string =>
  policy.endorsements.reduce((end, e) => (e.newEndDate && e.newEndDate > end ? e.newEndDate : end), policy.endDate);

export interface ExpiryStatus {
  level: ExpiryLevel;
  /** Dias até o fim (negativo = vencida há tantos dias). */
  days: number;
  label: string;
}

export const expiryStatus = (endDate: string, today: string): ExpiryStatus => {
  const days = daysBetween(today, endDate);
  if (days < 0) return { level: 'EXPIRED', days, label: `Vencida há ${-days} ${-days === 1 ? 'dia' : 'dias'}` };
  const label = days === 0 ? 'Vence hoje' : `Vigente, faltam ${days} ${days === 1 ? 'dia' : 'dias'}`;
  if (days <= EXPIRY_DAYS.critical) return { level: 'CRITICAL', days, label };
  if (days <= EXPIRY_DAYS.warning) return { level: 'WARNING', days, label };
  return { level: 'OK', days, label };
};

export const policyStatus = (policy: InsurancePolicy, today: string): ExpiryStatus =>
  expiryStatus(effectiveEndDate(policy), today);

export const worstStatus = (statuses: ExpiryStatus[]): ExpiryStatus | null =>
  statuses.reduce<ExpiryStatus | null>(
    (worst, s) => (!worst || LEVEL_ORDER[s.level] < LEVEL_ORDER[worst.level] || (s.level === worst.level && s.days < worst.days) ? s : worst),
    null
  );

// ─── Valores ─────────────────────────────────────────────────────────────────

/** Prêmio da apólice + prêmios dos endossos. */
export const policyPremiumTotal = (policy: InsurancePolicy): number =>
  policy.premium + policy.endorsements.reduce((s, e) => s + (e.premium || 0), 0);

export interface ContractTotals {
  budget: number;
  /** Soma dos prêmios (apólices + endossos). */
  realized: number;
  /** Orçado − realizado; negativo = estourou o orçado. */
  balance: number;
}

export const contractTotals = (contract: InsuranceContract): ContractTotals => {
  const realized = contract.policies.reduce((s, p) => s + policyPremiumTotal(p), 0);
  return { budget: contract.budget, realized, balance: contract.budget - realized };
};

export interface PortfolioSummary extends ContractTotals {
  contracts: number;
  policies: number;
  byLevel: Record<ExpiryLevel, number>;
}

export const summarizePortfolio = (contracts: InsuranceContract[], today: string): PortfolioSummary => {
  const byLevel: Record<ExpiryLevel, number> = { EXPIRED: 0, CRITICAL: 0, WARNING: 0, OK: 0 };
  let budget = 0;
  let realized = 0;
  let policies = 0;
  contracts.forEach(c => {
    const t = contractTotals(c);
    budget += t.budget;
    realized += t.realized;
    c.policies.forEach(p => {
      policies++;
      byLevel[policyStatus(p, today).level]++;
    });
  });
  return { contracts: contracts.length, policies, byLevel, budget, realized, balance: budget - realized };
};

export interface ExpiryAlert {
  contract: InsuranceContract;
  policy: InsurancePolicy;
  status: ExpiryStatus;
  endDate: string;
}

/** Apólices vencidas ou que vencem em até 60 dias, da mais urgente para a menos. */
export const expiryAlerts = (contracts: InsuranceContract[], today: string): ExpiryAlert[] =>
  contracts
    .flatMap(contract => contract.policies.map(policy => ({ contract, policy, status: policyStatus(policy, today), endDate: effectiveEndDate(policy) })))
    .filter(a => a.status.level !== 'OK')
    .sort((a, b) => a.status.days - b.status.days);

// ─── Edição ──────────────────────────────────────────────────────────────────

export const upsertById = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some(x => x.id === item.id) ? list.map(x => (x.id === item.id ? item : x)) : [...list, item];

export const updateContract = (contracts: InsuranceContract[], contractId: string, change: (c: InsuranceContract) => InsuranceContract) =>
  contracts.map(c => (c.id === contractId ? change(c) : c));

export const updatePolicy = (contracts: InsuranceContract[], contractId: string, policyId: string, change: (p: InsurancePolicy) => InsurancePolicy) =>
  updateContract(contracts, contractId, c => ({ ...c, policies: c.policies.map(p => (p.id === policyId ? change(p) : p)) }));

export const upsertEndorsement = (policy: InsurancePolicy, endorsement: InsuranceEndorsement): InsurancePolicy => ({
  ...policy,
  endorsements: upsertById(policy.endorsements, endorsement),
});

// ─── Planilha de importação ──────────────────────────────────────────────────

/** Uma linha por apólice; os dados do contrato se repetem nas linhas do mesmo contrato. */
export const IMPORT_COLUMNS = {
  contract: 'Contrato',
  client: 'Cliente',
  object: 'Objeto',
  contractValue: 'Valor do contrato',
  budget: 'Orçado seguros',
  broker: 'Corretora',
  contactName: 'Contato',
  contactEmail: 'E-mail',
  contactPhone: 'Telefone',
  type: 'Tipo',
  percentage: 'Percentual',
  insurer: 'Seguradora',
  policyNumber: 'Nº apólice',
  startDate: 'Início vigência',
  endDate: 'Fim vigência',
  premium: 'Prêmio',
} as const;

const MAX_IMPORT_ENDORSEMENTS = 10;

const normHeader = (h: unknown) =>
  String(h ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** 1234.5, "R$ 1.234,50", "1234,50". */
export const parseMoney = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = text(v).replace(/R\$\s*/i, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

/** 0.1, "10%", "10" → 0,1. */
export const parsePercentage = (v: unknown): number | null => {
  if (typeof v === 'number') return v > 1 ? v / 100 : v;
  const t = text(v).replace('%', '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? (n > 1 || text(v).includes('%') ? n / 100 : n) : null;
};

const toIsoDate = (v: unknown): string | undefined => {
  if (v instanceof Date) return todayIso(v);
  return parseExcelDate(typeof v === 'string' ? v.trim() : v);
};

export interface InsuranceImportResult {
  contracts: InsuranceContract[];
  errors: string[];
}

/** Lê a planilha (linhas com cabeçalho na primeira). `newId` gera os ids. */
export const parseInsuranceSheet = (rows: unknown[][], newId: () => string): InsuranceImportResult => {
  const errors: string[] = [];
  const header = (rows[0] ?? []).map(normHeader);
  const col = (name: string) => header.indexOf(normHeader(name));
  const idx = Object.fromEntries(Object.entries(IMPORT_COLUMNS).map(([k, name]) => [k, col(name)])) as Record<keyof typeof IMPORT_COLUMNS, number>;
  const required: (keyof typeof IMPORT_COLUMNS)[] = ['contract', 'type', 'insurer', 'policyNumber', 'startDate', 'endDate', 'premium'];
  const missing = required.filter(k => idx[k] < 0).map(k => IMPORT_COLUMNS[k]);
  if (missing.length) return { contracts: [], errors: [`Coluna(s) não encontrada(s): ${missing.join(', ')}.`] };

  const endorsementCols = Array.from({ length: MAX_IMPORT_ENDORSEMENTS }, (_, i) => ({
    end: col(`Endosso ${i + 1} - fim`),
    premium: col(`Endosso ${i + 1} - prêmio`),
  })).filter(c => c.end >= 0 || c.premium >= 0);

  const byContract = new Map<string, InsuranceContract>();
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const get = (k: keyof typeof IMPORT_COLUMNS) => (idx[k] >= 0 ? row[idx[k]] : undefined);
    const contractKey = text(get('contract'));
    if (!contractKey && row.every(v => text(v) === '')) return; // linha vazia
    if (!contractKey) { errors.push(`Linha ${line}: sem contrato.`); return; }

    const startDate = toIsoDate(get('startDate'));
    const endDate = toIsoDate(get('endDate'));
    const premium = parseMoney(get('premium'));
    if (!startDate || !endDate) { errors.push(`Linha ${line}: início ou fim de vigência inválido.`); return; }
    if (premium === null) { errors.push(`Linha ${line}: prêmio inválido.`); return; }

    const endorsements: InsuranceEndorsement[] = [];
    endorsementCols.forEach(c => {
      const end = c.end >= 0 ? toIsoDate(row[c.end]) : undefined;
      const value = c.premium >= 0 ? parseMoney(row[c.premium]) : null;
      if (end || value) endorsements.push({ id: newId(), ...(end && { newEndDate: end }), premium: value ?? 0 });
    });

    let contract = byContract.get(contractKey);
    if (!contract) {
      contract = {
        id: newId(),
        contract: contractKey,
        client: text(get('client')),
        object: text(get('object')),
        contractValue: parseMoney(get('contractValue')) ?? 0,
        budget: parseMoney(get('budget')) ?? 0,
        policies: [],
      };
      byContract.set(contractKey, contract);
    }
    contract.policies.push({
      id: newId(),
      type: text(get('type')),
      broker: text(get('broker')),
      contact: { name: text(get('contactName')), email: text(get('contactEmail')), phone: text(get('contactPhone')) },
      percentage: parsePercentage(get('percentage')),
      insurer: text(get('insurer')),
      policyNumber: text(get('policyNumber')).replace(/^N[º°o]\s*/i, ''),
      startDate,
      endDate,
      premium,
      endorsements,
    });
  });

  return { contracts: [...byContract.values()], errors };
};

/** Junta a importação na carteira: contrato com o mesmo número é substituído; os outros entram. */
export const mergeImportedContracts = (current: InsuranceContract[], imported: InsuranceContract[]) => {
  const key = (c: InsuranceContract) => c.contract.toLowerCase();
  const importedKeys = new Set(imported.map(key));
  const replaced = current.filter(c => importedKeys.has(key(c))).length;
  return {
    contracts: [...current.filter(c => !importedKeys.has(key(c))), ...imported],
    added: imported.length - replaced,
    replaced,
  };
};
