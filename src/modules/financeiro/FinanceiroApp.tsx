import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  Database,
  LayoutDashboard,
  PencilLine,
  Loader2,
  Lock,
  PieChart,
  RefreshCw,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../contexts/AuthContext';
import { canAccessFinanceiroGerencial } from '../iam/types';
import { CorporateSidebar, SidebarItem } from '../../components/navigation/CorporateSidebar';
import { FinConsultaPayload } from './lib/gerencialEngine';
import { fetchFinConsulta } from './services/finConsultaService';
import { DashboardGerencialPage } from './pages/DashboardGerencialPage';
import { AnaliseDadosPage } from './pages/AnaliseDadosPage';
import { CentrosCustoPage } from './pages/CentrosCustoPage';
import { DigitacaoPage } from './pages/DigitacaoPage';
import { AssistentePage } from './pages/AssistentePage';
import { ComprasPage } from './pages/ComprasPage';

type FinTab = 'GERENCIAL' | 'CENTROS_CUSTO' | 'ANALISE' | 'COMPRAS' | 'DIGITACAO' | 'ASSISTENTE';

const TABS: {
  id: FinTab;
  label: string;
  subtitle: string;
  icon: SidebarItem['icon'];
  ready: boolean;
}[] = [
  {
    id: 'GERENCIAL',
    label: 'Visão Gerencial',
    subtitle: 'Evolução Mensal, Indicadores e Demonstrativos Financeiros Gerenciais',
    icon: LayoutDashboard,
    ready: true,
  },
  {
    id: 'CENTROS_CUSTO',
    label: 'Centros de Custo',
    subtitle: 'Ranking por CC DR: faturamento, custo e margem × Budget/Forecast',
    icon: Building2,
    ready: true,
  },
  {
    id: 'ANALISE',
    label: 'Análise de Dados',
    subtitle: 'Estrutura do resultado e DRE pelo plano de contas × Budget/Forecast',
    icon: PieChart,
    ready: true,
  },
  {
    id: 'COMPRAS',
    label: 'Compras',
    subtitle: 'Pedidos de compra do Protheus: comprometido, volume e controle',
    icon: ShoppingCart,
    ready: true,
  },
  {
    id: 'DIGITACAO',
    label: 'Medições e Previsões',
    subtitle: 'Digitação das medições de obra e das previsões semanais por grupo contábil',
    icon: PencilLine,
    ready: true,
  },
  {
    id: 'ASSISTENTE',
    label: 'Assistente IA',
    subtitle: 'Pergunte sobre resultado, desvios, centros de custo, contas e fornecedores',
    icon: Sparkles,
    ready: true,
  },
];

const formatGeneratedAt = (iso?: string): string => {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

const PlaceholderTab: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div className="mx-auto max-w-xl rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-[#0b1d4f]">
      <PieChart className="h-6 w-6" />
    </div>
    <h2 className="text-lg font-bold text-slate-900">{title}</h2>
    <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
    <p className="mt-4 inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
      Próxima etapa do módulo Financeiro
    </p>
  </div>
);

export const FinanceiroApp: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, logout } = useAuth();

  const [activeTab, setActiveTab] = useState<FinTab>('GERENCIAL');
  const [payload, setPayload] = useState<FinConsultaPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Piloto: só super admin e quem tem a liberação individual (IAM → "Financeiro · Gerencial").
  const hasAccess = canAccessFinanceiroGerencial(profile);

  const loadData = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await fetchFinConsulta(force);
      setPayload(data);
      if (force) toast.success('Base financeira atualizada do BigQuery.');
    } catch (err) {
      console.error('[FinanceiroApp] Erro ao consultar finConsulta:', err);
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar a base financeira no BigQuery.';
      setError(msg);
      if (force) toast.error('Falha ao atualizar a base financeira.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!hasAccess) {
      setLoading(false);
      return;
    }
    void loadData(false);
  }, [hasAccess, loadData]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const sidebarItems: SidebarItem[] = [
    ...TABS.map(t => ({
      key: t.id,
      label: t.label,
      icon: t.icon,
      onClick: () => setActiveTab(t.id),
      isActive: activeTab === t.id,
    })),
    ...(profile?.isSuperAdmin
      ? [
          {
            key: 'CARGAS',
            label: 'Cargas Financeiras',
            icon: Database,
            onClick: () => navigate('/financeiro/cargas'),
            isActive: false,
          },
        ]
      : []),
  ];

  const currentTab = TABS.find(t => t.id === activeTab) ?? TABS[0];

  if (!hasAccess) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Acesso restrito</h1>
          <p className="mt-2 text-sm text-slate-600">
            Seu perfil não possui permissão para o módulo <strong>Financeiro</strong>. Solicite a
            liberação no Painel Master (IAM).
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-5 rounded-xl bg-[#0b1d4f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132c70]"
          >
            Voltar ao início
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 font-inter">
      <CorporateSidebar
        brand={{
          topLogoSrc: '/assets/dr-logo.png',
          title: 'Financeiro',
          subtitle: 'Lakehouse DR',
        }}
        items={sidebarItems}
        userDisplay={{
          name: user?.name || 'Usuário',
          role: user?.role || 'Membro',
          avatarUrl: user?.avatarUrl,
        }}
        onLogout={handleLogout}
        accountLinkTo="/config/account"
        storageKey="drnexus.sidebar.collapsed.financeiro"
      />

      <main className="relative flex-1 overflow-y-auto bg-slate-50">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-6 py-3.5 backdrop-blur-md lg:px-8">
          <div>
            <h1 className="text-lg font-bold text-slate-900">{currentTab.label}</h1>
            <p className="text-xs text-slate-500">{currentTab.subtitle}</p>
          </div>

          <div className="flex items-center gap-3">
            {payload && (
              <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 sm:flex">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>
                  BigQuery · {payload.meta.fontesCarregadas.length} fonte(s)
                  {payload.meta.geradoEm ? ` · ${formatGeneratedAt(payload.meta.geradoEm)}` : ''}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={loading || refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Atualizando...' : 'Atualizar'}
            </button>
          </div>
        </header>

        <div className="p-5 lg:p-7">
          {loading ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5">
                <Loader2 className="h-5 w-5 animate-spin text-[#0b1d4f]" />
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    Consultando o Lakehouse Financeiro no BigQuery...
                  </p>
                  <p className="text-xs text-slate-500">
                    Carregando Razão TOTVS, Valores Gerenciais, Budget, Forecast e Dimensões.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white xl:col-span-6" />
                <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white xl:col-span-6" />
              </div>
              <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            </div>
          ) : error ? (
            <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-slate-900">
                    Não foi possível carregar os dados financeiros
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">{error}</p>
                  <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                    Verifique se a Cloud Function{' '}
                    <code className="font-mono font-semibold text-slate-700">finConsulta</code> já
                    foi publicada no Firebase e se as dimensões e o Razão foram carregados em{' '}
                    <strong className="text-slate-700">/financeiro/cargas</strong>.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void loadData(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b1d4f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132c70]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Tentar novamente
                    </button>
                    {profile?.isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => navigate('/financeiro/cargas')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Database className="h-3.5 w-3.5" />
                        Abrir Cargas Financeiras
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : !payload ? null : activeTab === 'GERENCIAL' ? (
            <DashboardGerencialPage
              payload={payload}
              onOpenCargas={
                profile?.isSuperAdmin ? () => navigate('/financeiro/cargas') : undefined
              }
            />
          ) : activeTab === 'CENTROS_CUSTO' ? (
            <CentrosCustoPage payload={payload} />
          ) : activeTab === 'ANALISE' ? (
            <AnaliseDadosPage payload={payload} />
          ) : activeTab === 'COMPRAS' ? (
            <ComprasPage />
          ) : activeTab === 'ASSISTENTE' ? (
            <AssistentePage />
          ) : activeTab === 'DIGITACAO' ? (
            <DigitacaoPage
              payload={payload}
              podeImportar={profile?.isSuperAdmin === true}
              onBaseAlterada={() => void loadData(true)}
            />
          ) : (
            <PlaceholderTab title={currentTab.label} subtitle={currentTab.subtitle} />
          )}
        </div>
      </main>
    </div>
  );
};

export default FinanceiroApp;
