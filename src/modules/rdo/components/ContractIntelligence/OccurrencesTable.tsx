/**
 * OccurrencesTable.tsx
 * Tabela de análise e classificação de ocorrências do RDO.
 */

import React, { useEffect, useState, useMemo } from 'react';
import { Search, Download, ChevronUp, ChevronDown } from 'lucide-react';
import * as XLSX from 'xlsx';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { OccurrenceFact, OccurrenceEligibility } from '../../src/analytics/types/analyticsTypes';
import { Team } from '../../types';
import { useParametersStore } from '../../src/stores/parametersStore';
import { sortClassifications } from '../../utils/occurrenceClassifications';

interface OccurrencesTableProps {
  facts: OccurrenceFact[];
  projectName?: string;
  teams?: Team[];
  onNavigateToRDO?: (rdoId: string, teamId: string) => void;
  onCategoryChange?: (rdoId: string, occurrenceIndex: number, newCategory: string) => void;
  onEligibilityChange?: (rdoId: string, occurrenceIndex: number, newEligibility: string) => void;
}

const ELIGIBILITY_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  'Contratante':   { label: 'Contratante',   color: '#2563eb', bg: '#dbeafe' },
  'Contratada':   { label: 'Contratada',   color: '#b45309', bg: '#fef3c7' },
  'Força maior':     { label: 'Força maior',     color: '#dc2626', bg: '#fee2e2' },
  'Não Classificado':       { label: 'Não Classificado',       color: '#64748b', bg: '#f1f5f9' },
  'POTENCIAL_PLEITO':   { label: 'Potencial Pleito',   color: '#2563eb', bg: '#dbeafe' },
  'RISCO_CONTRATADA':   { label: 'Risco Contratada',   color: '#b45309', bg: '#fef3c7' },
  'REQUER_ANALISE':     { label: 'Requer Análise',     color: '#64748b', bg: '#f1f5f9' },
  'NAO_ELEGIVEL':       { label: 'Não Elegível',       color: '#64748b', bg: '#f1f5f9' },
};

const NUM = (v: number, dec = 1) => v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

function KpiCard({ label, value, color }: { label: string; value: string | number; color: string }) {
  return (
    <div style={{
      flex: '1 1 200px', minWidth: 160,
      background: '#ffffff', border: '1px solid #e2e8f0',
      borderRadius: 12, padding: '16px', textAlign: 'center',
    }}>
      <div style={{ fontSize: 24, fontWeight: 700, color }}>{value}</div>
      <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>{label}</div>
    </div>
  );
}

export function OccurrencesTable({ facts, projectName, teams = [], onNavigateToRDO, onCategoryChange, onEligibilityChange }: OccurrencesTableProps) {
  const [eligibilityFilter, setEligibilityFilter] = useState<'ALL' | OccurrenceEligibility>('ALL');
  const [sortKey, setSortKey] = useState<keyof OccurrenceFact>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Opções de classificação: cadastro da aba Parâmetros.
  const classifications = useParametersStore(s => s.occurrenceClassifications);
  const classificationsLoaded = useParametersStore(s => s.loaded);
  const loadParameters = useParametersStore(s => s.actions.loadParameters);
  useEffect(() => {
    if (!classificationsLoaded) loadParameters();
  }, [classificationsLoaded, loadParameters]);
  const classificationNames = useMemo(() => sortClassifications(classifications).map(c => c.name), [classifications]);
  const classificationSet = useMemo(() => new Set(classificationNames), [classificationNames]);
  /** Só vale o que está cadastrado; texto fora do cadastro aparece como não classificada. */
  const registered = (category?: string) => (category && classificationSet.has(category) ? category : '');

  const filtered = useMemo(() => {
    return facts.filter(f => {
      if (eligibilityFilter !== 'ALL' && f.eligibility !== eligibilityFilter) return false;
      return true;
    });
  }, [facts, eligibilityFilter]);

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      const as = String(av ?? '');
      const bs = String(bv ?? '');
      return sortDir === 'asc' ? as.localeCompare(bs) : bs.localeCompare(as);
    });
  }, [filtered, sortKey, sortDir]);

  const summary = useMemo(() => {
    const totalHours = filtered.reduce((s, f) => s + f.impactHours, 0);
    const pleitos = filtered.filter(f => f.eligibility === 'POTENCIAL_PLEITO' || f.eligibility === 'Contratante').length;
    const riscos = filtered.filter(f => f.eligibility === 'RISCO_CONTRATADA' || f.eligibility === 'Contratada').length;
    
    return { totalHours, pleitos, riscos, total: filtered.length };
  }, [filtered]);

  const handleSort = (key: keyof OccurrenceFact) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  const chartData = useMemo(() => {
    const dataMap: Record<string, number> = {};
    filtered.forEach(f => {
      const cat = registered(f.category) || 'Não classificada';
      if (!dataMap[cat]) dataMap[cat] = 0;
      dataMap[cat] += f.impactHours;
    });
    return Object.keys(dataMap).map(key => ({
      name: key,
      hours: Number(dataMap[key].toFixed(2))
    })).sort((a, b) => b.hours - a.hours);
  }, [filtered, classificationSet]);

  const SortIcon = ({ k }: { k: keyof OccurrenceFact }) =>
    sortKey === k ? (sortDir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : null;

  const thStyle: React.CSSProperties = {
    padding: '10px 12px', textAlign: 'left', color: '#64748b', fontSize: 13,
    fontWeight: 600, cursor: 'pointer', borderBottom: '1px solid #e2e8f0',
    userSelect: 'none', whiteSpace: 'nowrap',
  };
  const tdStyle: React.CSSProperties = {
    padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #e2e8f0',
    verticalAlign: 'middle'
  };

  const handleExportExcel = () => {
    const dataToExport = sorted.map(f => ({
      Data: f.date,
      Descrição: f.description,
      Classificação: registered(f.category) || 'Não classificada',
      Turma: teams.find(t => t.id === f.teamId)?.name || f.teamId,
      'Impacto (h)': f.status === 'SEM_DURACAO_EXPLICITA' ? '—' : f.impactHours,
      Responsabilidade: ELIGIBILITY_CONFIG[f.eligibility]?.label || f.eligibility
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ocorrências");
    XLSX.writeFile(wb, `Ocorrencias_${projectName || 'Projeto'}.xlsx`);
  };

  return (
    <div style={{ fontFamily: "'Inter', sans-serif", color: '#1e293b' }}>
      <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', margin: 0 }}>Classificação de Ocorrências</h2>
          {projectName && <p style={{ color: '#64748b', margin: '4px 0 0', fontSize: 13 }}>Projeto: <strong>{projectName}</strong></p>}
        </div>
        <button 
          onClick={handleExportExcel}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: '#10b981', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 600, cursor: 'pointer', transition: 'background 0.2s' }}
          onMouseOver={e => e.currentTarget.style.background = '#059669'}
          onMouseOut={e => e.currentTarget.style.background = '#10b981'}
        >
          <Download size={16} /> Exportar Excel
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <KpiCard label="Ocorrências" value={summary.total} color="#2563eb" />
        <KpiCard label="Horas Impactadas" value={NUM(summary.totalHours)} color="#b45309" />
        <KpiCard label="Potencial Pleito / Contratante" value={summary.pleitos} color="#dc2626" />
        <KpiCard label="Risco Contratada" value={summary.riscos} color="#b45309" />
      </div>

      {chartData.length > 0 && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '20px', marginBottom: 24, height: 350 }}>
          <h3 style={{ fontSize: 16, fontWeight: 600, color: '#1e293b', margin: '0 0 16px 0' }}>Impacto por Classificação de Ocorrência</h3>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}h`} />
              <Tooltip 
                cursor={{ fill: '#f1f5f9' }} 
                contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8, color: '#0f172a' }}
                itemStyle={{ color: '#2563eb' }}
                formatter={(value: number) => [`${value}h`, 'Impacto']}
              />
              <Bar dataKey="hours" fill="#60a5fa" radius={[4, 4, 0, 0]} barSize={40} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          value={eligibilityFilter}
          onChange={e => setEligibilityFilter(e.target.value as any)}
          style={{ padding: '8px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, color: '#0f172a' }}
        >
          <option value="ALL">Todas as Responsabilidades</option>
          {Object.entries(ELIGIBILITY_CONFIG).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
      </div>

      <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid #e2e8f0' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead style={{ background: '#ffffff' }}>
            <tr>
              <th style={thStyle} onClick={() => handleSort('date')}>Data <SortIcon k="date" /></th>
              <th style={thStyle} onClick={() => handleSort('description')}>Descrição <SortIcon k="description" /></th>
              <th style={thStyle} onClick={() => handleSort('category')}>Classificação <SortIcon k="category" /></th>
              <th style={thStyle}>Turma</th>
              <th style={{ ...thStyle, textAlign: 'right' }} onClick={() => handleSort('impactHours')}>Impacto (h) <SortIcon k="impactHours" /></th>
              <th style={thStyle} onClick={() => handleSort('eligibility')}>Responsabilidade <SortIcon k="eligibility" /></th>
              <th style={{ ...thStyle, textAlign: 'center' }}>Ação</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((f, i) => {
              const st = ELIGIBILITY_CONFIG[f.eligibility || 'Não Classificado'] || ELIGIBILITY_CONFIG['Não Classificado'];
              return (
                <tr key={i} style={{ background: i % 2 === 0 ? 'transparent' : '#f8fafc' }}>
                  <td style={{ ...tdStyle, color: '#64748b', whiteSpace: 'nowrap' }}>{f.date}</td>
                  <td style={{ ...tdStyle, color: '#1e293b', maxWidth: 200, whiteSpace: 'normal' }}>{f.description}</td>
                  <td style={{ ...tdStyle, color: '#334155', minWidth: 260, maxWidth: 340 }}>
                    <select
                      value={registered(f.category)}
                      title={registered(f.category) || 'Não classificada'}
                      disabled={!onCategoryChange}
                      onChange={(e) => {
                        if (e.target.value !== registered(f.category) && onCategoryChange) {
                          onCategoryChange(f.rdoId, f.occurrenceIndex, e.target.value);
                        }
                      }}
                      style={{
                        width: '100%', padding: '6px 8px', borderRadius: '6px',
                        background: '#f8fafc', border: '1px solid #e2e8f0',
                        color: registered(f.category) ? '#0f172a' : '#94a3b8', fontSize: '13px', cursor: 'pointer',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      <option value="">Não classificada</option>
                      {classificationNames.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </td>
                  <td style={{ ...tdStyle, color: '#64748b' }}>{teams.find(t => t.id === f.teamId)?.name || f.teamId}</td>
                  <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: f.impactHours > 0 ? '#b45309' : '#64748b' }}>
                    {f.status === 'SEM_DURACAO_EXPLICITA' ? '—' : NUM(f.impactHours)}
                  </td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                    <select
                      value={f.eligibility || 'Não Classificado'}
                      onChange={(e) => onEligibilityChange && onEligibilityChange(f.rdoId, f.occurrenceIndex, e.target.value)}
                      style={{
                        padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 500,
                        background: st.bg, color: st.color, border: `1px solid ${st.color}44`,
                        cursor: 'pointer', outline: 'none'
                      }}
                    >
                      <option value="Contratante">Contratante</option>
                      <option value="Contratada">Contratada</option>
                      <option value="Força maior">Força maior</option>
                      <option value="Não Classificado">Não Classificado</option>
                      {!['Contratante', 'Contratada', 'Força maior', 'Não Classificado'].includes(f.eligibility || '') && (
                         <option value={f.eligibility}>{st.label}</option>
                      )}
                    </select>
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>
                    <button 
                      onClick={() => onNavigateToRDO && onNavigateToRDO(f.rdoId, f.teamId)}
                      style={{ padding: '4px 12px', background: 'rgba(96,165,250,0.1)', border: '1px solid rgba(96,165,250,0.2)', borderRadius: 6, color: '#2563eb', fontSize: 11, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }}
                    >
                      Ir para RDO
                    </button>
                  </td>
                </tr>
              );
            })}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={7} style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Nenhum registro encontrado.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
