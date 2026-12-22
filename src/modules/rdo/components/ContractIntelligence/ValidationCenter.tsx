/**
 * ValidationCenter.tsx
 * Painel para exibição de alertas e inconsistências encontradas pelos motores analíticos.
 */

import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle, ChevronDown, ChevronRight, Info, Plus } from 'lucide-react';

export interface ValidationItem {
  id: string;
  type: 'error' | 'warning' | 'info' | 'success';
  title: string;
  description: string;
  module: 'RECURSOS' | 'MEDICAO' | 'PRODUTIVIDADE' | 'OCORRENCIAS' | 'IMPRODUTIVIDADE' | 'GERAL';
}

import { DimensionItem } from '../../src/analytics/types/analyticsTypes';
import { DimensionAdjustModal, DimensionAdjustTarget } from './DimensionAdjustModal';
import { ultimaQuantidade, vigenciaDoItem } from '../../utils/dimensionAdjustments';

interface ValidationCenterProps {
  issues: ValidationItem[];
  dimensions?: DimensionItem[];
  /** Grava a lista de itens ajustada (aditivo ou novo recurso). Sem ela a tabela é só leitura. */
  onSaveDimensions?: (items: DimensionItem[]) => Promise<void>;
}

const TYPE_CONFIG = {
  error: { color: '#dc2626', bg: '#fee2e2', border: '#fca5a5', icon: AlertCircle, label: 'Erro Crítico' },
  warning: { color: '#b45309', bg: '#fef3c7', border: '#a16207', icon: AlertTriangle, label: 'Aviso' },
  info: { color: '#2563eb', bg: '#dbeafe', border: '#1e40af', icon: Info, label: 'Informativo' },
  success: { color: '#16a34a', bg: '#dcfce7', border: '#14532d', icon: CheckCircle, label: 'Validado' }
};

export function ValidationCenter({ issues, dimensions = [], onSaveDimensions }: ValidationCenterProps) {
  const [ajuste, setAjuste] = useState<DimensionAdjustTarget | null>(null);
  const summary = useMemo(() => {
    return {
      errors: issues.filter(i => i.type === 'error').length,
      warnings: issues.filter(i => i.type === 'warning').length,
      infos: issues.filter(i => i.type === 'info').length,
      successes: issues.filter(i => i.type === 'success').length,
      total: issues.length
    };
  }, [issues]);

  // Alertas começam recolhidos: numa obra grande passam de 200 e escondiam a tabela de equivalências.
  const [alertsOpen, setAlertsOpen] = useState(false);

  if (issues.length === 0 && dimensions.length === 0 && !onSaveDimensions) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 24px', background: '#ffffff', borderRadius: 16, border: '1px dashed #e2e8f0' }}>
        <CheckCircle size={48} color="#16a34a" style={{ margin: '0 auto 16px' }} />
        <h3 style={{ color: '#0f172a', fontSize: 18, marginBottom: 8 }}>Tudo Certo!</h3>
        <p style={{ color: '#64748b', maxWidth: 400, margin: '0 auto' }}>Não foram detectadas inconsistências nos dados de entrada ou nas parametrizações contratuais desta obra.</p>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "'Inter', sans-serif" }}>
      <div style={{ display: 'flex', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px', background: '#ffffff', padding: 16, borderRadius: 12, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 24, fontWeight: 'bold', color: '#dc2626' }}>{summary.errors}</div>
          <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>Erros Críticos</div>
        </div>
        <div style={{ flex: '1 1 200px', background: '#ffffff', padding: 16, borderRadius: 12, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 24, fontWeight: 'bold', color: '#b45309' }}>{summary.warnings}</div>
          <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>Avisos e Inconsistências</div>
        </div>
        <div style={{ flex: '1 1 200px', background: '#ffffff', padding: 16, borderRadius: 12, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 24, fontWeight: 'bold', color: '#2563eb' }}>{summary.infos}</div>
          <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>Informativos</div>
        </div>
        <div style={{ flex: '1 1 200px', background: '#ffffff', padding: 16, borderRadius: 12, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 24, fontWeight: 'bold', color: '#16a34a' }}>{summary.successes}</div>
          <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>Validados com Sucesso</div>
        </div>
      </div>

      {(dimensions.length > 0 || onSaveDimensions) && (
        <div style={{ marginBottom: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
            <h3 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', margin: 0 }}>Equivalências Validadas (Recursos)</h3>
            {onSaveDimensions && (
              <button type="button" onClick={() => setAjuste({ kind: 'novo' })} style={btnPrimary}>
                <Plus size={14} /> Novo recurso
              </button>
            )}
          </div>
          <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid #e2e8f0' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead style={{ background: '#ffffff' }}>
                <tr>
                  <th style={{ padding: '10px 16px', textAlign: 'left', color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>Item Padrão</th>
                  <th style={{ padding: '10px 16px', textAlign: 'left', color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>Equivalência (RDO)</th>
                  <th style={{ padding: '10px 16px', textAlign: 'left', color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>Grupo</th>
                  <th style={{ padding: '10px 16px', textAlign: 'center', color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>Vigência</th>
                  <th style={{ padding: '10px 16px', textAlign: 'right', color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>Qtd. Mensal</th>
                  <th style={{ padding: '10px 16px', textAlign: 'right', color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>Custo Unitário Mensal</th>
                  {onSaveDimensions && <th style={{ padding: '10px 16px', borderBottom: '1px solid #e2e8f0' }} />}
                </tr>
              </thead>
              <tbody>
                {dimensions.map((dim, i) => (
                  <tr key={i} style={{ background: i % 2 === 0 ? 'transparent' : '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '10px 16px', color: '#1e293b', fontWeight: 500 }}>{dim.name}</td>
                    <td style={{ padding: '10px 16px', color: dim.rdoEquivalent ? '#16a34a' : '#64748b' }}>{dim.rdoEquivalent || '—'}</td>
                    <td style={{ padding: '10px 16px', color: '#64748b' }}>{dim.group}</td>
                    <td style={{ padding: '10px 16px', color: '#64748b', textAlign: 'center', fontSize: 12 }}>
                      {vigenciaDoItem(dim).inicio ? vigenciaDoItem(dim).inicio.split('-').reverse().join('/') : 'Início'}
                      <span style={{ margin: '0 4px', color: '#475569' }}>até</span>
                      {vigenciaDoItem(dim).fim ? vigenciaDoItem(dim).fim.split('-').reverse().join('/') : 'Fim'}
                      {(dim.origem === 'MANUAL' || dim.ajustadoEm) && (
                        <span title={dim.origem === 'MANUAL' ? 'Cadastrado na tela' : 'Aditivado na tela'} style={{ marginLeft: 6, fontSize: 10, background: '#e0e7ff', color: '#3730a3', padding: '1px 6px', borderRadius: 8 }}>
                          {dim.origem === 'MANUAL' ? 'novo' : 'aditivo'}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '10px 16px', color: '#334155', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {ultimaQuantidade(dim).toLocaleString('pt-BR')}
                    </td>
                    <td style={{ padding: '10px 16px', color: '#1d4ed8', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {dim.monthlyUnitCost > 0 ? dim.monthlyUnitCost.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00'}
                    </td>
                    {onSaveDimensions && (
                      <td style={{ padding: '6px 16px', textAlign: 'right' }}>
                        <button type="button" onClick={() => setAjuste({ kind: 'aditivo', index: i })} style={btnSecondary} title="Mais prazo e/ou mais recurso">
                          Aditivo
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {issues.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setAlertsOpen(o => !o)}
            aria-expanded={alertsOpen}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%', marginBottom: alertsOpen ? 16 : 0,
              background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 16px',
              cursor: 'pointer', textAlign: 'left'
            }}
          >
            {alertsOpen ? <ChevronDown size={18} color="#475569" /> : <ChevronRight size={18} color="#475569" />}
            <span style={{ fontSize: 16, fontWeight: 600, color: '#0f172a' }}>Alertas e validações ({summary.total})</span>
            <span style={{ marginLeft: 'auto', fontSize: 13, color: '#2563eb', fontWeight: 500 }}>
              {alertsOpen ? 'Recolher' : 'Expandir'}
            </span>
          </button>
          {alertsOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {issues.map(issue => {
              const cfg = TYPE_CONFIG[issue.type];
              const Icon = cfg.icon;
              return (
                <div key={issue.id} style={{
                  display: 'flex', gap: 16, background: cfg.bg, border: `1px solid ${cfg.border}`,
                  padding: 16, borderRadius: 12, alignItems: 'flex-start'
                }}>
                  <div style={{ marginTop: 2 }}>
                    <Icon size={20} color={cfg.color} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
                      <h4 style={{ margin: 0, color: cfg.color, fontSize: 15, fontWeight: 600 }}>{issue.title}</h4>
                      <span style={{ fontSize: 11, background: 'rgba(15,23,42,0.06)', padding: '2px 8px', borderRadius: 10, color: '#0f172a' }}>
                        Módulo: {issue.module}
                      </span>
                    </div>
                    <p style={{ margin: 0, color: '#1e293b', fontSize: 14, lineHeight: 1.5 }}>{issue.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {ajuste && onSaveDimensions && (
        <DimensionAdjustModal items={dimensions} target={ajuste} onClose={() => setAjuste(null)} onSave={onSaveDimensions} />
      )}
    </div>
  );
}

const btnPrimary: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, background: '#2563eb', color: '#ffffff', border: 'none',
  borderRadius: 8, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
};
const btnSecondary: React.CSSProperties = {
  background: '#ffffff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: 6,
  padding: '4px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
};

