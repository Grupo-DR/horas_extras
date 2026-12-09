export type ScopeType = 'ALL' | 'REGIONAL' | 'COST_CENTER';

export type Scope =
    | { type: 'ALL' }
    | { type: 'REGIONAL'; regionals: string[] }
    | { type: 'COST_CENTER'; costCenters: string[] };

export type CommercialRole = 'COMMERCIAL_ADMIN' | 'COMMERCIAL_VIEWER' | 'IAM_ADMIN';

export type CHRole =
    | 'CH_ADMIN'              // Administração do módulo (RH): cadastros + fluxo do gerente; não aprova
    | 'CH_MANAGER'            // Gerente de obra ou de setor: revisa/planeja e envia ao diretor
    | 'CH_COSTCENTER_PLANNER' // Engenheiro: planeja e envia ao gerente
    | 'CH_APPROVER'           // Diretor/Presidente: aprova ou devolve
    | 'CH_AUDITOR_VIEWER';    // Somente leitura

export type LegacyCHRole =
    | CHRole
    | 'HC_ADMIN'
    | 'HC_MANAGER'
    | 'HC_COSTCENTER_PLANNER'
    | 'HC_APPROVER'
    | 'HC_AUDITOR_VIEWER';

export type ConstructionRole =
    | 'CONSTRUCTION_ADMIN'
    | 'CONSTRUCTION_MANAGER'
    | 'CONSTRUCTION_VIEWER';

export type SSMARole =
    | 'SSMA_ADMIN'            // Super Admin (sistema) — não exposto na UI
    | 'SSMA_MANAGER'           // Gerente de SSMA
    | 'SSMA_REGIONAL_MANAGER'  // Gerente Regional
    | 'SSMA_SITE_MANAGER'      // Gestor de Obra
    | 'SSMA_SUPERVISOR'        // Supervisor de SSMA
    | 'SSMA_TECHNICIAN'        // Técnico de Segurança (TST)
    | 'SSMA_FOREMAN'           // Encarregado
    | 'SSMA_VIEWER';           // Visualizador (Apenas Leitura)

export interface ModuleAccess<R> {
    enabled: boolean;
    role: R;
    scope?: Scope; // Required if enabled for HC
}

export interface UserProfileDoc {
    uid: string;
    email: string;
    displayName: string;

    jobTitle?: string;
    department?: string;
    avatarUrl?: string;

    isSuperAdmin?: boolean; // Developer/Backup

    /**
     * Funcionalidades liberadas individualmente (pilotos). Fica fora de `modules`
     * porque o IAM regrava o bloco de cada módulo ao salvar o perfil.
     */
    features?: UserFeatures;

    status?: 'invited' | 'active' | 'disabled';

    modules: {
        commercial?: {
            enabled: boolean;
            role: CommercialRole;
        };
        human_capital?: {
            enabled: boolean;
            role: CHRole;
            scope: Scope;
        };
        construction_vli?: {
            enabled: boolean;
            role: ConstructionRole;
        };
        construction_rdo?: {
            enabled: boolean;
            role: ConstructionRole;
        };
        ssma?: {
            enabled: boolean;
            role: SSMARole;
            scope: Scope;
        };
        bi_reports?: string[];
    };

    createdAt: string;
    createdBy: string;
    updatedAt: string;
    updatedBy: string;

    disabledAt?: string;
    disabledBy?: string;
    disableReason?: string;
}

/** Funcionalidades liberadas por pessoa, independentes do papel no módulo. */
export interface UserFeatures {
    /** Auditoria de Ponto (Carol Clock In): CPF e localização das batidas. */
    clockinAudit?: boolean;
    /** Módulo Financeiro (Visão Gerencial, Centros de Custo, Análise de Dados) — piloto. */
    financeiroGerencial?: boolean;
}

// Helpers

/** Auditoria de Ponto: só perfis com a liberação explícita (nem super admin entra sem ela). */
/** Módulo Financeiro (lakehouse): super admin ou liberação individual. */
export const canAccessFinanceiroGerencial = (
    profile: Pick<UserProfileDoc, 'features' | 'isSuperAdmin'> | null | undefined
): boolean => profile?.isSuperAdmin === true || profile?.features?.financeiroGerencial === true;

export const canAccessClockinAudit = (profile: Pick<UserProfileDoc, 'features'> | null | undefined): boolean =>
    profile?.features?.clockinAudit === true;

export const normalizeCHRole = (role?: string): CHRole | undefined => {
    if (!role) return undefined;

    // Temporary compatibility for user_profiles created before the CH_* standard.
    const normalized = role.startsWith('HC_') ? role.replace('HC_', 'CH_') : role;
    return ['CH_ADMIN', 'CH_MANAGER', 'CH_COSTCENTER_PLANNER', 'CH_APPROVER', 'CH_AUDITOR_VIEWER'].includes(normalized)
        ? normalized as CHRole
        : undefined;
};

/**
 * CCs do escopo do Capital Humano no formato gravado nos lançamentos e no
 * headcount: sem pontos (3028.01 → 302801), sem vazios e sem repetidos.
 * As regras do Firestore comparam o valor exato; com ponto, o usuário via a
 * obra mas não conseguia gravar.
 */
export const normalizeScopeCostCenters = (costCenters: string[]): string[] =>
    Array.from(new Set(costCenters.map(cc => cc.replace(/\./g, '').trim()).filter(Boolean)));

export const canPlan = (role?: LegacyCHRole): boolean => {
    const normalizedRole = normalizeCHRole(role);
    if (!normalizedRole) return false;
    return ['CH_ADMIN', 'CH_MANAGER', 'CH_COSTCENTER_PLANNER', 'CH_APPROVER'].includes(normalizedRole);
};

/**
 * Gestão de usuários (IAM): só super admin e admin do IAM, o mesmo critério das
 * regras do Firestore (isIAMAdmin) e das Cloud Functions de contas (verifyAdmin).
 */
export const canManageProfiles = (profile: UserProfileDoc | null | undefined): boolean =>
    !!profile && (profile.isSuperAdmin === true || profile.modules.commercial?.role === 'IAM_ADMIN');

export const canReadAll = (role?: LegacyCHRole): boolean => {
    const normalizedRole = normalizeCHRole(role);
    if (!normalizedRole) return false;
    return ['CH_ADMIN', 'CH_AUDITOR_VIEWER', 'CH_APPROVER'].includes(normalizedRole);
};

export const canApprove = (role?: LegacyCHRole): boolean => {
    const normalizedRole = normalizeCHRole(role);
    if (!normalizedRole) return false;
    return normalizedRole === 'CH_APPROVER';
};

export const canAccessSettings = (role?: LegacyCHRole): boolean => {
    return normalizeCHRole(role) === 'CH_ADMIN';
};

export const canManageHeadcount = (role?: LegacyCHRole): boolean => {
    return normalizeCHRole(role) === 'CH_ADMIN';
};

export const canManageBudgets = (role?: LegacyCHRole): boolean => {
    return normalizeCHRole(role) === 'CH_ADMIN';
};

// SSMA Helpers

export const canViewSSMA = (profile: UserProfileDoc | null | undefined): boolean => {
    if (!profile) return false;
    if (profile.isSuperAdmin) return true;
    if (!profile.modules.ssma?.enabled) return false;
    return true; // All roles with module enabled can at least view (within scope)
};

export const canEditSSMA = (profile: UserProfileDoc | null | undefined): boolean => {
    if (!profile) return false;
    if (profile.isSuperAdmin) return true;
    if (!profile.modules.ssma?.enabled) return false;
    const role = profile.modules.ssma.role;
    return ['SSMA_ADMIN', 'SSMA_MANAGER', 'SSMA_REGIONAL_MANAGER', 'SSMA_SITE_MANAGER', 'SSMA_SUPERVISOR', 'SSMA_TECHNICIAN', 'SSMA_FOREMAN'].includes(role);
};

export const canManageSSMA = (profile: UserProfileDoc | null | undefined): boolean => {
    if (!profile) return false;
    if (profile.isSuperAdmin) return true;
    if (!profile.modules.ssma?.enabled) return false;
    return profile.modules.ssma.role === 'SSMA_ADMIN';
};

export const getSSMAScope = (profile: UserProfileDoc | null | undefined): Scope | null => {
    if (!profile) return null;
    if (profile.isSuperAdmin) return { type: 'ALL' };
    if (!profile.modules.ssma?.enabled) return null;
    return profile.modules.ssma.scope;
};

export const canManageSSMARegisters = (profile: UserProfileDoc | null | undefined): boolean => {
    if (!profile) return false;
    if (profile.isSuperAdmin) return true;
    if (!profile.modules.ssma?.enabled) return false;
    const role = profile.modules.ssma.role;
    return ['SSMA_ADMIN', 'SSMA_MANAGER'].includes(role);
};

export const canManageSSMATargets = (profile: UserProfileDoc | null | undefined): boolean => {
    if (!profile) return false;
    if (profile.isSuperAdmin) return true;
    if (!profile.modules.ssma?.enabled) return false;
    const role = profile.modules.ssma.role;
    return ['SSMA_ADMIN', 'SSMA_MANAGER'].includes(role);
};

export const isSSMAOperationalRole = (profile: UserProfileDoc | null | undefined): boolean => {
    if (!profile) return false;
    if (!profile.modules.ssma?.enabled) return false;
    const role = profile.modules.ssma.role;
    return ['SSMA_SITE_MANAGER', 'SSMA_SUPERVISOR', 'SSMA_TECHNICIAN', 'SSMA_FOREMAN', 'SSMA_VIEWER'].includes(role);
};
