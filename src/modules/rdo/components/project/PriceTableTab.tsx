import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, FileSpreadsheet, History, Info, Upload, User } from 'lucide-react';
import { useAuth } from '../../../../../contexts/AuthContext';
import { useCanWriteRdo } from '../../hooks/useCanWriteRdo';
import { PriceTableActor, PriceTableOriginType, PriceTableVersion, Project } from '../../types';
import { formatMoney } from '../../utils';
import {
  formatValidityPeriod,
  getLatestPriceTableVersion,
  hasProjectPriceTable,
  PRICE_TABLE_APPLY_MODE_LABELS,
  PRICE_TABLE_ORIGIN_LABELS,
} from '../../utils/priceTableVersioning';
import { ImportPriceTableVersionInput } from '../../src/stores/projectStore';
import { Badge, Button, EmptyState, PageHeader, SearchInput, TableCard, Td, Th } from '../ui';
import { PriceTableImportModal } from './PriceTableImportModal';

interface PriceTableTabProps {
  project: Project;
  onImportVersion: (input: ImportPriceTableVersionInput) => Promise<void>;
}

const formatDateTime = (iso?: string) => {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const originBadgeTone = (origin: PriceTableOriginType): 'info' | 'warning' | 'success' | 'neutral' => {
  switch (origin) {
    case 'ORIGINAL':
      return 'info';
    case 'ADITIVO':
      return 'warning';
    case 'RENOVACAO':
      return 'success';
    case 'REAJUSTE':
      return 'info';
    default:
      return 'neutral';
  }
};

/** Tabela de preços versionada da obra (metadados de importação, vigência, histórico e itens). */
export const PriceTableTab: React.FC<PriceTableTabProps> = ({ project, onImportVersion }) => {
  const { user } = useAuth();
  const canWrite = useCanWriteRdo();

  const [search, setSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const versions = useMemo(
    () => [...(project.priceTableVersions ?? [])].sort((a, b) => b.versionNumber - a.versionNumber),
    [project.priceTableVersions]
  );

  const latestVersion = useMemo(() => getLatestPriceTableVersion(project), [project]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(latestVersion?.id ?? null);

  // Ao trocar de obra ou importar nova versão, seleciona automaticamente a versão mais recente ativa.
  useEffect(() => {
    setSelectedVersionId(latestVersion?.id ?? null);
    setSearch('');
  }, [project.id, latestVersion?.id]);

  const selectedVersion: PriceTableVersion | null = useMemo(
    () => versions.find(v => v.id === selectedVersionId) ?? latestVersion,
    [versions, selectedVersionId, latestVersion]
  );

  const isLegacy = versions.length === 0 && (project.services?.length ?? 0) > 0;
  const hasTable = hasProjectPriceTable(project);

  const items = useMemo(() => {
    if (selectedVersion) return selectedVersion.items;
    return project.services ?? [];
  }, [selectedVersion, project.services]);

  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? items.filter(s => `${s.code} ${s.scope}`.toLowerCase().includes(term)) : items;
  }, [items, search]);

  const actor: PriceTableActor = useMemo(
    () => ({
      uid: user?.id || 'unknown',
      name: user?.name || user?.email || 'Usuário',
      email: user?.email || '',
    }),
    [user]
  );

  const importButton = canWrite ? (
    <Button
      variant={hasTable ? 'secondary' : 'primary'}
      icon={Upload}
      onClick={() => setImportOpen(true)}
    >
      {hasTable ? 'Nova versão' : 'Importar tabela'}
    </Button>
  ) : null;

  const modal = importOpen && canWrite ? (
    <PriceTableImportModal
      project={project}
      actor={actor}
      onClose={() => setImportOpen(false)}
      onConfirmImport={onImportVersion}
    />
  ) : null;

  if (!hasTable) {
    return (
      <>
        <EmptyState
          icon={FileSpreadsheet}
          title="Tabela de preços não importada"
          description={
            project.rdoModel === 'VALE_NOVAS_FERROVIAS'
              ? 'Importe a PQ da Vale (.xlsx) informando vigência e origem. Sem ela a IA não identifica os serviços dos RDOs e a produção fica em R$ 0.'
              : 'Importe a planilha de preços (QQP VLI ou PQ Vale) informando vigência e origem. Sem ela a produção dos RDOs fica em R$ 0.'
          }
          action={importButton ?? undefined}
        />
        {modal}
      </>
    );
  }

  const activeVersionsCount = versions.filter(v => v.status === 'ACTIVE').length;
  const isViewingHistorical =
    selectedVersion !== null && latestVersion !== null && selectedVersion.id !== latestVersion.id;

  const effectiveRange = selectedVersion
    ? formatValidityPeriod(selectedVersion.effectiveStartDate, selectedVersion.effectiveEndDate)
    : 'Contrato todo';
  const importedRange = selectedVersion
    ? formatValidityPeriod(selectedVersion.importedStartDate, selectedVersion.importedEndDate)
    : null;
  const wasTrimmed = Boolean(selectedVersion && importedRange && importedRange !== effectiveRange);

  return (
    <>
      <PageHeader
        title="Tabela de preços"
        subtitle={
          versions.length > 0
            ? `${versions.length} versão(ões) registrada(s) · ${activeVersionsCount} ativa(s) na linha do tempo`
            : `${items.length} itens (tabela legada sem histórico de versões)`
        }
        actions={
          <>
            {versions.length > 0 && (
              <Button
                variant="secondary"
                icon={History}
                onClick={() => setShowHistory(v => !v)}
              >
                {showHistory ? 'Ocultar histórico' : `Histórico (${versions.length})`}
              </Button>
            )}
            {importButton}
          </>
        }
      />

      {/* Card de status da versão em exibição */}
      {selectedVersion ? (
        <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-6 items-center rounded-md bg-[#0b1d4f] px-2 font-mono text-xs font-semibold text-white">
                v{selectedVersion.versionNumber}
              </span>
              <Badge tone={originBadgeTone(selectedVersion.originType)}>
                {PRICE_TABLE_ORIGIN_LABELS[selectedVersion.originType]}
              </Badge>
              <Badge tone={selectedVersion.status === 'ACTIVE' ? 'success' : 'neutral'}>
                {selectedVersion.status === 'ACTIVE' ? 'Ativa na vigência' : 'Substituída'}
              </Badge>
              {selectedVersion.referenceNote && (
                <span className="text-xs font-medium text-slate-600">· {selectedVersion.referenceNote}</span>
              )}
            </div>
            {isViewingHistorical && latestVersion && (
              <Button variant="ghost" onClick={() => setSelectedVersionId(latestVersion.id)}>
                Voltar para v{latestVersion.versionNumber} (atual)
              </Button>
            )}
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-start gap-2">
              <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <div>
                <p className="text-slate-500">Vigência efetiva</p>
                <p className="font-medium text-slate-900">{effectiveRange}</p>
                {wasTrimmed && (
                  <p className="text-[11px] text-amber-700" title="Vigência originalmente informada no upload">
                    Original: {importedRange}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <div>
                <p className="text-slate-500">Importada em</p>
                <p className="font-medium text-slate-900">{formatDateTime(selectedVersion.importedAt)}</p>
                <p className="text-[11px] text-slate-500">
                  {PRICE_TABLE_APPLY_MODE_LABELS[selectedVersion.applyMode]}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <div className="min-w-0">
                <p className="text-slate-500">Importada por</p>
                <p className="truncate font-medium text-slate-900" title={selectedVersion.importedBy.email}>
                  {selectedVersion.importedBy.name}
                </p>
                {selectedVersion.importedBy.email && (
                  <p className="truncate text-[11px] text-slate-500">{selectedVersion.importedBy.email}</p>
                )}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <div className="min-w-0">
                <p className="text-slate-500">Arquivo / Modelo</p>
                <p className="truncate font-medium text-slate-900" title={selectedVersion.fileName}>
                  {selectedVersion.fileName}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {selectedVersion.source} · {selectedVersion.itemCount.toLocaleString('pt-BR')} itens
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        isLegacy && (
          <div className="mb-4 flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <div>
              <p className="font-medium">Tabela legada (sem histórico de versões) · Vigência: Contrato todo</p>
              <p className="mt-0.5 text-blue-800/90">
                Ao importar uma nova versão, esta tabela atual será preservada automaticamente como v1 (Legado) para
                manter o histórico dos RDOs anteriores.
              </p>
            </div>
          </div>
        )
      )}

      {/* Histórico de versões */}
      {showHistory && versions.length > 0 && (
        <div className="mb-4">
          <TableCard footer="Clique em uma versão para inspecionar os preços importados nela.">
            <thead>
              <tr>
                <Th>Versão</Th>
                <Th>Origem / Ref.</Th>
                <Th>Vigência efetiva</Th>
                <Th>Importada em</Th>
                <Th>Importada por</Th>
                <Th>Arquivo</Th>
                <Th align="right">Itens</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {versions.map(v => {
                const isSelected = selectedVersion?.id === v.id;
                const eff = formatValidityPeriod(v.effectiveStartDate, v.effectiveEndDate);
                const orig = formatValidityPeriod(v.importedStartDate, v.importedEndDate);
                return (
                  <tr
                    key={v.id}
                    onClick={() => setSelectedVersionId(v.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#0b1d4f]/[0.05]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <Td className="whitespace-nowrap font-mono font-semibold text-slate-900">
                      v{v.versionNumber}
                      {isSelected && <span className="ml-1.5 text-[11px] font-normal text-[#0b1d4f]">(em tela)</span>}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={originBadgeTone(v.originType)}>{PRICE_TABLE_ORIGIN_LABELS[v.originType]}</Badge>
                        {v.referenceNote && <span className="text-xs text-slate-500">{v.referenceNote}</span>}
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <span className="text-slate-800">{eff}</span>
                      {orig !== eff && (
                        <span className="block text-[11px] text-amber-700">Original: {orig}</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-slate-600">{formatDateTime(v.importedAt)}</Td>
                    <Td className="whitespace-nowrap text-slate-700" title={v.importedBy.email}>
                      {v.importedBy.name}
                    </Td>
                    <Td className="max-w-[200px] truncate text-slate-500" title={`${v.fileName} (${v.source})`}>
                      {v.fileName}
                    </Td>
                    <Td align="right">{v.itemCount.toLocaleString('pt-BR')}</Td>
                    <Td className="whitespace-nowrap">
                      <Badge tone={v.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {v.status === 'ACTIVE' ? 'Ativa' : 'Substituída'}
                      </Badge>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableCard>
        </div>
      )}

      {/* Busca e tabela de serviços */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por código ou descrição" />
        {selectedVersion && (
          <span className="text-xs text-slate-500">
            Exibindo <strong>v{selectedVersion.versionNumber}</strong> · {items.length.toLocaleString('pt-BR')} item(ns)
          </span>
        )}
      </div>

      <TableCard
        footer={
          visibleItems.length !== items.length
            ? `Mostrando ${visibleItems.length.toLocaleString('pt-BR')} de ${items.length.toLocaleString('pt-BR')} itens`
            : undefined
        }
      >
        <thead>
          <tr>
            <Th>Código</Th>
            <Th>Descrição</Th>
            <Th align="center">Unid.</Th>
            <Th align="right">Preço unitário</Th>
          </tr>
        </thead>
        <tbody>
          {visibleItems.map((service, idx) => (
            <tr key={`${service.code}_${idx}`} className="hover:bg-slate-50">
              <Td className="whitespace-nowrap font-mono text-xs text-slate-600">{service.code}</Td>
              <Td className="text-slate-900">{service.scope}</Td>
              <Td align="center">{service.unit}</Td>
              <Td align="right" className="whitespace-nowrap font-medium text-slate-900">
                {formatMoney(service.value)}
              </Td>
            </tr>
          ))}
          {visibleItems.length === 0 && (
            <tr>
              <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                Nenhum item encontrado.
              </td>
            </tr>
          )}
        </tbody>
      </TableCard>

      {modal}
    </>
  );
};
