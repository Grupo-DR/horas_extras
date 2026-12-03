/**
 * Importação do "Quadro de Quantidades e Preços" (QQP) da VLI.
 *
 * - O cabeçalho (ITEM, CODIGO SAP, DESCRIÇÃO, UNID., QUANTIDADE, PREÇO UNITÁRIO) pode estar em
 *   qualquer coluna (no modelo atual começa na C); as colunas são achadas pelo texto.
 * - O arquivo costuma ter mais de uma aba com o mesmo quadro (cópia sem quantidades, alternativa
 *   sem preços). Vale a aba com mais itens com preço; no empate, a de maior valor total.
 * - O código do serviço é o CODIGO SAP, que é o que o RDO da VLI cita ("S.VPC-00357 - ESCAVAR SOLO MEC").
 *   Quando o mesmo código aparece em mais de um item (ex.: S.VPI-00001 em várias mobilizações, com
 *   preços diferentes), o número do item entra no código: "S.VPI-00001/9".
 * - Linhas de grupo ("PROJETO VIA LIMPA") e o total do contrato ficam de fora (sem unidade/preço).
 */
import type { WorkBook } from 'xlsx';
import { utils } from 'xlsx';
import { ServiceItem } from '../types';

const norm = (v: unknown) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

interface QqpColumns {
  item: number;
  code: number;
  desc: number;
  unit: number;
  qty: number;
  price: number;
}

interface QqpRow {
  item: string;
  sap: string;
  description: string;
  unit: string;
  qty: number;
  price: number;
}

const findColumns = (rows: unknown[][]): { headerIdx: number; cols: QqpColumns } | null => {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const h = rows[i].map(norm);
    const code = h.findIndex(c => c === 'CODIGO SAP' || c.startsWith('CODIGO SAP'));
    if (code < 0) continue;
    const cols: QqpColumns = {
      item: h.findIndex(c => c === 'ITEM'),
      code,
      desc: h.findIndex(c => c.startsWith('DESCRI')),
      unit: h.findIndex(c => c.startsWith('UNID')),
      qty: h.findIndex(c => c.startsWith('QUANT')),
      price: h.findIndex(c => c.startsWith('PRECO UNIT')),
    };
    if (cols.desc >= 0 && cols.unit >= 0 && cols.price >= 0) return { headerIdx: i, cols };
  }
  return null;
};

const readSheet = (workbook: WorkBook, name: string): QqpRow[] | null => {
  const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, blankrows: false, defval: '' });
  const found = findColumns(rows);
  if (!found) return null;
  const { headerIdx, cols } = found;
  const out: QqpRow[] = [];
  for (const row of rows.slice(headerIdx + 1)) {
    const sap = String(row[cols.code] ?? '').trim();
    const unit = String(row[cols.unit] ?? '').trim();
    const price = row[cols.price];
    if (!sap || !unit || typeof price !== 'number') continue;
    const qty = cols.qty >= 0 && typeof row[cols.qty] === 'number' ? (row[cols.qty] as number) : 0;
    out.push({
      item: cols.item >= 0 ? String(row[cols.item] ?? '').trim() : '',
      sap,
      description: String(row[cols.desc] ?? '').replace(/\s+/g, ' ').trim(),
      unit,
      qty,
      price,
    });
  }
  return out;
};

/** É um QQP da VLI: alguma aba tem o cabeçalho com CODIGO SAP. */
export const isVliQQP = (workbook: WorkBook): boolean =>
  workbook.SheetNames.some(name => {
    const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, blankrows: false, defval: '' });
    return findColumns(rows) !== null;
  });

export interface VliQQPResult {
  sheet: string;
  services: ServiceItem[];
}

export const parseVliQQP = (workbook: WorkBook): VliQQPResult => {
  let best: { sheet: string; rows: QqpRow[]; total: number } | null = null;
  for (const sheet of workbook.SheetNames) {
    const rows = readSheet(workbook, sheet);
    if (!rows?.length) continue;
    const total = rows.reduce((s, r) => s + r.qty * r.price, 0);
    if (!best || rows.length > best.rows.length || (rows.length === best.rows.length && total > best.total)) {
      best = { sheet, rows, total };
    }
  }
  if (!best) throw new Error('Nenhum item com código SAP, unidade e preço unitário encontrado no QQP da VLI.');

  const repeated = new Map<string, number>();
  best.rows.forEach(r => repeated.set(r.sap, (repeated.get(r.sap) ?? 0) + 1));

  const seen = new Set<string>();
  const services: ServiceItem[] = [];
  best.rows.forEach(r => {
    const code = (repeated.get(r.sap) ?? 0) > 1 && r.item ? `${r.sap}/${r.item}` : r.sap;
    if (seen.has(code)) return;
    seen.add(code);
    services.push({ code, scope: r.item ? `${r.item} · ${r.description}` : r.description, unit: r.unit, value: r.price });
  });
  return { sheet: best.sheet, services };
};
