import React, { useState } from 'react';
import { fmtValor, lerValorDigitado } from '../../lib/digitacaoView';

interface Props {
  /** Grade a que a célula pertence (navegação por Enter/setas e colagem do Excel). */
  grade: string;
  linha: number;
  coluna: number;
  valor: number | null;
  alterado: boolean;
  destaque?: boolean;
  disabled?: boolean;
  onChange: (valor: number | null) => void;
  /** Colagem de um bloco (várias linhas/colunas copiadas do Excel) a partir desta célula. */
  onColarBloco?: (linha: number, coluna: number, bloco: (number | null)[][]) => void;
}

const focar = (grade: string, linha: number, coluna: number) => {
  const el = document.querySelector<HTMLInputElement>(`input[data-grade="${grade}"][data-l="${linha}"][data-c="${coluna}"]`);
  if (el) {
    el.focus();
    el.select();
  }
};

/** Campo de valor em reais: mostra formatado, edita como texto livre (1.234,56) e aceita colar do Excel. */
export const CelulaValor: React.FC<Props> = ({ grade, linha, coluna, valor, alterado, destaque, disabled, onChange, onColarBloco }) => {
  const [texto, setTexto] = useState<string | null>(null);
  const editando = texto !== null;
  const invalido = editando && lerValorDigitado(texto) === undefined;

  const confirmar = () => {
    if (texto === null) return;
    const v = lerValorDigitado(texto);
    if (v !== undefined && v !== valor) onChange(v);
    setTexto(null);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      data-grade={grade}
      data-l={linha}
      data-c={coluna}
      disabled={disabled}
      value={editando ? texto : fmtValor(valor)}
      onFocus={e => {
        setTexto(valor === null ? '' : fmtValor(valor));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={e => setTexto(e.target.value)}
      onBlur={confirmar}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') {
          e.preventDefault();
          confirmar();
          focar(grade, linha + 1, coluna);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          confirmar();
          focar(grade, linha - 1, coluna);
        } else if (e.key === 'Escape') {
          setTexto(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
      onPaste={e => {
        const dados = e.clipboardData.getData('text');
        if (!onColarBloco || !/[\t\n]/.test(dados.trim())) return;
        e.preventDefault();
        const bloco = dados
          .replace(/\r/g, '')
          .replace(/\n$/, '')
          .split('\n')
          .map(l => l.split('\t').map(c => lerValorDigitado(c) ?? null));
        setTexto(null);
        onColarBloco(linha, coluna, bloco);
      }}
      title={invalido ? 'Valor inválido: use números, por exemplo 1.234,56' : undefined}
      className={`h-7 w-full min-w-[96px] rounded-md border px-2 text-right text-xs tabular-nums outline-none transition focus:border-[#0b1d4f] focus:bg-white focus:ring-1 focus:ring-[#0b1d4f]/30 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${
        invalido
          ? 'border-rose-400 bg-rose-50 text-rose-700'
          : alterado
            ? 'border-amber-300 bg-amber-50 text-slate-900'
            : destaque
              ? 'border-blue-200 bg-blue-50/40 text-slate-900'
              : 'border-slate-200 bg-white text-slate-800'
      }`}
    />
  );
};
