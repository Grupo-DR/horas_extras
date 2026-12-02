import React, { useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { Project, ServiceItem } from '../../types';
import { formatMoney } from '../../utils';
import { Button, EmptyState, PageHeader, SearchInput, TableCard, Td, Th } from '../ui';

interface PriceTableTabProps {
  project: Project;
  onUpload: (file: File) => void;
}

const isoToBr = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '');

const validity = (service: ServiceItem) =>
  service.startDate || service.endDate
    ? `${isoToBr(service.startDate) || 'início'} a ${isoToBr(service.endDate) || 'fim'}`
    : 'Contrato todo';

/** Tabela de preços da obra (código, descrição, unidade, vigência e preço), usada para valorizar os RDOs. */
export const PriceTableTab: React.FC<PriceTableTabProps> = ({ project, onUpload }) => {
  const fileInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const services = useMemo(() => project.services ?? [], [project.services]);

  const visibleServices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? services.filter(s => `${s.code} ${s.scope}`.toLowerCase().includes(term)) : services;
  }, [services, search]);

  const importButton = (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = '';
        }}
      />
      <Button variant={services.length ? 'secondary' : 'primary'} icon={Upload} onClick={() => fileInput.current?.click()}>
        {services.length ? 'Atualizar tabela' : 'Importar tabela'}
      </Button>
    </>
  );

  if (services.length === 0) {
    return (
      <EmptyState
        icon={FileSpreadsheet}
        title="Tabela de preços não importada"
        description={project.rdoModel === 'VALE_NOVAS_FERROVIAS'
          ? 'Importe a PQ da Vale (.xlsx). Sem ela a IA não identifica os serviços dos RDOs e a produção fica em R$ 0.'
          : 'Importe a planilha com código, descrição, unidade, preço e vigência. Sem ela a produção dos RDOs fica em R$ 0.'}
        action={importButton}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Tabela de preços"
        subtitle={`${services.length} itens · usados para valorizar a produção dos RDOs`}
        actions={importButton}
      />
      <div className="mb-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por código ou descrição" />
      </div>
      <TableCard footer={visibleServices.length !== services.length ? `Mostrando ${visibleServices.length} de ${services.length} itens` : undefined}>
        <thead>
          <tr>
            <Th>Código</Th>
            <Th>Descrição</Th>
            <Th align="center">Unid.</Th>
            <Th>Vigência</Th>
            <Th align="right">Preço unitário</Th>
          </tr>
        </thead>
        <tbody>
          {visibleServices.map((service, idx) => (
            <tr key={`${service.code}_${service.startDate ?? ''}_${idx}`} className="hover:bg-slate-50">
              <Td className="whitespace-nowrap font-mono text-xs text-slate-600">{service.code}</Td>
              <Td className="text-slate-900">{service.scope}</Td>
              <Td align="center">{service.unit}</Td>
              <Td className="whitespace-nowrap text-slate-500">{validity(service)}</Td>
              <Td align="right" className="whitespace-nowrap font-medium text-slate-900">{formatMoney(service.value)}</Td>
            </tr>
          ))}
          {visibleServices.length === 0 && (
            <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">Nenhum item encontrado.</td></tr>
          )}
        </tbody>
      </TableCard>
    </>
  );
};
