/**
 * Indicadores dos RDOs (aba "Indicadores" do RDO Online): o que foi lançado nos RDOs de um
 * período, por obra ou consolidado.
 *
 * 01. RDOs lançados          04. Efetivo (pessoas e equipamentos)
 * 02. Pluviometria            05. Horas/homem (e horas de equipamento)
 * 03. Dias por tipo de clima  06. Impactos (ocorrências): quantidade e horas, total e por tipo
 *
 * Regras:
 * - "Dia de obra" = obra + data. Duas turmas da mesma obra no mesmo dia são um dia de obra.
 * - Dias úteis sem RDO: segunda a sexta (feriados não descontados) sem RDO da obra, dentro do
 *   período em que a obra lança RDO (do primeiro ao último RDO dela, sem passar de hoje).
 * - Pluviometria de um dia de obra = maior valor informado nos RDOs daquele dia (as turmas ficam
 *   no mesmo lugar). No consolidado, a média entre as obras que informaram.
 * - Clima: o pior tipo informado entre os RDOs do dia de obra, por turno (manhã e tarde).
 * - Efetivo médio diário = soma das quantidades do período ÷ dias com RDO (datas distintas).
 * - Horas/homem: horas informadas no RDO; sem horas, quantidade × 8 h (contadas como estimadas).
 * - Impactos: minutos de impacto das ocorrências; classificação e responsabilidade como na
 *   Inteligência Contratual.
 * - Performance (por RDO, somada no período), pessoas e equipamentos:
 *     HH líquida   = HH − 1 h de almoço por pessoa no dia
 *     HH impactada = horas de impacto do RDO × pessoas do RDO (a ocorrência para a equipe);
 *                    limitada à jornada líquida de cada pessoa no dia
 *     HM líquida   = equipamentos do RDO × jornada líquida da equipe no dia (o equipamento é
 *                    alugado e orçado para trabalhar a jornada toda; sem efetivo, 8 h − almoço)
 *     HM impactada = horas de impacto (limitadas à jornada) × equipamentos do RDO
 *     Performance  = (HH + HM líquidas − HH + HM impactadas) ÷ (HH + HM líquidas)
 * - Orçado × real (dimensões da obra, Inteligência Contratual), por obra e mês:
 *     qtd orçada = plano do mês do item; qtd real = soma das quantidades no RDO ÷ dias com RDO
 *     da obra no mês (efetivo médio diário). R$ = qtd × custo mensal unitário do item.
 *     RDO × item da dimensão pelo Item_RDO (ou Item_Padrao), como na Inteligência Contratual.
 *     Na tabela, quantidades = média mensal do período (soma ÷ meses do período).
 * - Por função/equipamento: HH orçadas = qtd. orçada × dias úteis do mês (seg–sex) × 8 h;
 *   HH reais = horas do RDO; HH de impacto = parte da HH líquida da linha perdida no dia
 *   (mesma fração do RDO); R$ impacto = custo real do recurso na obra e mês × HH impacto ÷ HH
 *   líquida. Custo da improdutividade = soma do R$ impacto (mão de obra + equipamentos).
 *
 * Funções puras; a tela só formata.
 */
import type { RDOData, Team } from '../types';
import { normalizeItemName, parseBrazilianDate } from '../src/analytics/core/normalizer';
import type { DimensionItem } from '../src/analytics/types/analyticsTypes';
import { findDimensionItemForRdoItem } from '../src/analytics/engines/resourcesMonthlyEngine';
import { classificarFuncao } from './rdoCalendar';
import { normalizeEligibility, resolveRegisteredCategory, UNCLASSIFIED_LABEL, type CanonicalEligibility } from './occurrenceAnalytics';

export const HORAS_PADRAO_DIA = 8;
/** Intervalo de almoço descontado por pessoa por dia na HH líquida. */
export const HORAS_ALMOCO_DIA = 1;

// ─── Datas ───────────────────────────────────────────────────────────────────

/** Data do RDO como AAAA-MM-DD ('' se inválida). Aceita DD/MM/AAAA e AAAA-MM-DD. */
export const chaveDia = (date: string): string => {
  const d = parseBrazilianDate(date ?? '');
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const rotuloMes = (monthKey: string): string => {
  const [y, m] = monthKey.split('-');
  return `${MESES[Number(m) - 1] ?? m}/${y}`;
};
export const rotuloDia = (dayKey: string): string => `${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)}`;

/** Meses (AAAA-MM) com RDO, em ordem. */
export const mesesComRdo = (rdos: RDOData[]): string[] =>
  [...new Set(rdos.map(r => chaveDia(r.date).slice(0, 7)).filter(Boolean))].sort();

/** Meses de `de` a `ate` (inclusive). */
export const mesesDoIntervalo = (de: string, ate: string): string[] => {
  const out: string[] = [];
  if (!/^\d{4}-\d{2}$/.test(de) || !/^\d{4}-\d{2}$/.test(ate) || de > ate) return out;
  let [y, m] = de.split('-').map(Number);
  for (let guard = 0; guard < 240; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > ate) break;
    out.push(key);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
};

// ─── Clima ───────────────────────────────────────────────────────────────────

export type TipoClima = 'Bom' | 'Nublado' | 'Chuvoso' | 'Impraticável' | 'Não informado';
/** Do melhor para o pior; "Não informado" à parte. */
export const TIPOS_CLIMA: TipoClima[] = ['Bom', 'Nublado', 'Chuvoso', 'Impraticável', 'Não informado'];
const GRAVIDADE: Record<TipoClima, number> = { 'Não informado': 0, Bom: 1, Nublado: 2, Chuvoso: 3, 'Impraticável': 4 };

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Texto livre do RDO ("Claro", "Chuvoso", "Parcialmente nublado"…) → tipo de clima. */
export const classificarClima = (texto?: string | null): TipoClima => {
  const t = semAcento(texto ?? '').trim();
  if (!t) return 'Não informado';
  if (/impratic|interromp|paralis/.test(t)) return 'Impraticável';
  if (/chuv|garoa|precip|tempest|temporal|chuvisc/.test(t)) return 'Chuvoso';
  if (/nublad|encobert|nuvem|nebl|cinz/.test(t)) return 'Nublado';
  if (/claro|sol|limpo|bom|estavel|seco|aberto|quente/.test(t)) return 'Bom';
  return 'Não informado';
};

// ─── Cálculo ─────────────────────────────────────────────────────────────────

export interface ContagemHoras { quantidade: number; horas: number }

export interface IndicadoresRdo {
  /** 01 */
  totalRdos: number;
  diasDeObra: number;
  datasComRdo: number;
  diasUteisSemRdo: number;
  rdosPorMes: { mes: string; rdos: number; diasDeObra: number; diasUteisSemRdo: number }[];
  /** 02 — série por dia (ou mês, se `porMes`). mm = média entre obras que informaram. */
  pluviometria: {
    porMes: boolean;
    serie: { chave: string; rotulo: string; mm: number }[];
    acumuladoMm: number;
    /** Média dos pontos da série (mm por dia, ou por mês se `porMes`). */
    mediaMm: number;
    diasComChuva: number;
    maiorMm: number;
    maiorDia: string;
    diasInformados: number;
  };
  /** 03 — dias de obra por tipo de clima, por turno. */
  clima: { tipo: TipoClima; manha: number; tarde: number }[];
  /** 04 */
  efetivo: {
    mediaPessoas: number;
    mediaMod: number;
    mediaMoi: number;
    mediaEquipamentos: number;
    picoPessoas: number;
    picoEquipamentos: number;
    porMes: { mes: string; mod: number; moi: number; equipamentos: number }[];
    funcoes: { nome: string; grupo: 'MOD' | 'MOI'; media: number; pico: number }[];
    equipamentos: { nome: string; media: number; pico: number }[];
  };
  /** 05 */
  horas: {
    hh: number;
    hhMod: number;
    hhMoi: number;
    hhEstimadas: number;
    horasEquipamento: number;
    porMes: { mes: string; mod: number; moi: number; equipamentos: number }[];
    funcoes: { nome: string; grupo: 'MOD' | 'MOI'; hh: number }[];
  };
  /** HH líquida (sem almoço) menos HH perdida em impactos. */
  performance: {
    hhLiquida: number;
    hhAlmoco: number;
    hhImpactada: number;
    hhProdutiva: number;
    /** Horas-máquina (equipamentos). */
    hmLiquida: number;
    hmImpactada: number;
    /** Pessoas + equipamentos. */
    horasLiquidas: number;
    horasProdutivas: number;
    /** 0–1; null sem HH líquida. */
    indice: number | null;
    /** RDOs com impacto, mas sem efetivo (impacto não convertido em HH). */
    rdosImpactoSemEfetivo: number;
    porMes: { mes: string; horasLiquidas: number; horasImpactadas: number; indice: number | null }[];
  };
  orcamento: OrcamentoRdo;
  /** 06 */
  impactos: {
    total: ContagemHoras;
    semDuracao: number;
    porClassificacao: ({ nome: string } & ContagemHoras)[];
    porResponsabilidade: ({ nome: CanonicalEligibility } & ContagemHoras)[];
    porMes: ({ mes: string } & ContagemHoras)[];
  };
}

/** Linha da tabela orçado × real (função ou equipamento). */
export interface LinhaOrcamento {
  nome: string;
  grupo: string;
  /** Média mensal no período. */
  qtdOrcada: number;
  qtdReal: number;
  /** Maior quantidade num dia (soma das obras). */
  pico: number;
  custoOrcado: number;
  custoReal: number;
  /** custoReal − custoOrcado (positivo = acima do orçado). */
  gap: number;
  /** Lançado no RDO sem item correspondente nas dimensões (sem custo). */
  semOrcamento: boolean;
  /** Horas no período (HH para funções; horas-máquina para equipamentos). */
  hhOrcadas: number;
  hhReais: number;
  hhLiquidas: number;
  hhImpacto: number;
  custoImpacto: number;
  /** (HH líquidas − HH impacto) ÷ HH líquidas; null sem horas. */
  performance: number | null;
}

export interface OrcamentoRdo {
  /** Alguma obra do escopo tem dimensões cadastradas. */
  temDimensoes: boolean;
  obrasSemDimensoes: number;
  funcoes: LinhaOrcamento[];
  equipamentos: LinhaOrcamento[];
  totalFuncoes: { custoOrcado: number; custoReal: number; gap: number };
  totalEquipamentos: { custoOrcado: number; custoReal: number; gap: number };
  /** Custo da improdutividade (mão de obra e equipamentos parados por impactos). */
  improdutividade: { custo: number; maoDeObra: number; equipamentos: number; porMes: { mes: string; custo: number }[] };
}

export interface IndicadoresRdoInput {
  rdos: RDOData[];
  teams: Team[];
  /** Meses AAAA-MM (inclusive). */
  de: string;
  ate: string;
  /** Nomes das classificações cadastradas (Parâmetros). */
  classificacoes: string[];
  /** Data de referência (AAAA-MM-DD) para não contar dias futuros. Padrão: hoje. */
  hoje?: string;
  /** Itens das dimensões por obra (projectId). Sem isto, o orçado fica zerado. */
  dimensoes?: Record<string, DimensionItem[]>;
  /** Obras do escopo (para contar as que não têm dimensões). */
  obras?: string[];
}

const round = (n: number, casas = 2) => Number(n.toFixed(casas));

const somar = <K extends string>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/** Obra do RDO: a da turma; senão, a gravada no próprio RDO. */
const obraDoRdo = (obraDaTurma: Map<string, string>, r: RDOData) => obraDaTurma.get(r.teamId) ?? r.projectId ?? '';

type Perf = { liquida: number; impactada: number; hmLiquida: number; hmImpactada: number };
const indicePerf = (p: Perf): number | null => {
  const base = p.liquida + p.hmLiquida;
  return base > 0 ? round((base - p.impactada - p.hmImpactada) / base, 4) : null;
};

export const calcularIndicadoresRdo = (input: IndicadoresRdoInput): IndicadoresRdo => {
  const { de, ate } = input;
  const meses = mesesDoIntervalo(de, ate);
  const obraDaTurma = new Map(input.teams.map(t => [t.id, t.projectId]));
  const registrados = new Set(input.classificacoes);

  const rdos = input.rdos
    .map(r => ({ r, dia: chaveDia(r.date), obra: obraDoRdo(obraDaTurma, r) }))
    .filter(x => x.dia && x.dia.slice(0, 7) >= de && x.dia.slice(0, 7) <= ate);

  // 01 ─ RDOs
  const diasObra = new Set(rdos.map(x => `${x.obra}|${x.dia}`));
  const datas = new Set(rdos.map(x => x.dia));
  const rdosMes = new Map<string, number>();
  const diasObraMes = new Map<string, Set<string>>();
  for (const x of rdos) {
    const mes = x.dia.slice(0, 7);
    somar(rdosMes, mes, 1);
    if (!diasObraMes.has(mes)) diasObraMes.set(mes, new Set());
    diasObraMes.get(mes)!.add(`${x.obra}|${x.dia}`);
  }

  // Dias úteis sem RDO, por obra, dentro da faixa em que a obra lança RDO.
  const agora = new Date();
  const hoje = input.hoje ?? `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
  const diasPorObra = new Map<string, Set<string>>();
  for (const r of input.rdos) {
    const dia = chaveDia(r.date);
    if (!dia) continue;
    const obra = obraDoRdo(obraDaTurma, r);
    if (!diasPorObra.has(obra)) diasPorObra.set(obra, new Set());
    diasPorObra.get(obra)!.add(dia);
  }
  const semRdoMes = new Map<string, number>();
  for (const dias of diasPorObra.values()) {
    const ordenados = [...dias].sort();
    const primeiro = ordenados[0];
    const ultimo = ordenados[ordenados.length - 1] < hoje ? ordenados[ordenados.length - 1] : hoje;
    for (const m of meses) {
      const [y, mo] = m.split('-').map(Number);
      const nDias = new Date(y, mo, 0).getDate();
      for (let d = 1; d <= nDias; d++) {
        const dia = `${m}-${String(d).padStart(2, '0')}`;
        if (dia < primeiro || dia > ultimo || dias.has(dia)) continue;
        const semana = new Date(y, mo - 1, d).getDay();
        if (semana >= 1 && semana <= 5) somar(semRdoMes, m, 1);
      }
    }
  }

  // 02 ─ Pluviometria: maior valor por dia de obra; média entre obras por dia.
  const chuvaDiaObra = new Map<string, number>(); // obra|dia → mm
  for (const x of rdos) {
    const mm = Number(x.r.rainIndexMm);
    if (x.r.rainIndexMm === undefined || x.r.rainIndexMm === null || !Number.isFinite(mm) || mm < 0) continue;
    const k = `${x.obra}|${x.dia}`;
    chuvaDiaObra.set(k, Math.max(chuvaDiaObra.get(k) ?? 0, mm));
  }
  const chuvaPorDia = new Map<string, number[]>();
  for (const [k, mm] of chuvaDiaObra) {
    const dia = k.split('|')[1];
    if (!chuvaPorDia.has(dia)) chuvaPorDia.set(dia, []);
    chuvaPorDia.get(dia)!.push(mm);
  }
  const mediaDia = new Map([...chuvaPorDia].map(([dia, v]) => [dia, v.reduce((a, b) => a + b, 0) / v.length]));
  const porMesChuva = meses.length > 2;
  let serie: { chave: string; rotulo: string; mm: number }[];
  if (porMesChuva) {
    const acc = new Map<string, number>();
    for (const [dia, mm] of mediaDia) somar(acc, dia.slice(0, 7), mm);
    serie = meses.map(m => ({ chave: m, rotulo: rotuloMes(m), mm: round(acc.get(m) ?? 0, 1) }));
  } else {
    serie = [];
    for (const m of meses) {
      const [y, mo] = m.split('-').map(Number);
      const ultimo = new Date(y, mo, 0).getDate();
      for (let d = 1; d <= ultimo; d++) {
        const dia = `${m}-${String(d).padStart(2, '0')}`;
        serie.push({ chave: dia, rotulo: rotuloDia(dia), mm: round(mediaDia.get(dia) ?? 0, 1) });
      }
    }
  }
  let maiorMm = 0;
  let maiorDia = '';
  for (const [dia, mm] of mediaDia) if (mm > maiorMm) { maiorMm = mm; maiorDia = dia; }

  // 03 ─ Clima por dia de obra e turno (pior tipo do dia).
  const climaManha = new Map<string, TipoClima>();
  const climaTarde = new Map<string, TipoClima>();
  const pior = (m: Map<string, TipoClima>, k: string, t: TipoClima) => {
    const atual = m.get(k);
    if (!atual || GRAVIDADE[t] > GRAVIDADE[atual]) m.set(k, t);
  };
  for (const x of rdos) {
    const k = `${x.obra}|${x.dia}`;
    pior(climaManha, k, classificarClima(x.r.weatherMorning || x.r.weather));
    pior(climaTarde, k, classificarClima(x.r.weatherAfternoon || x.r.weather));
  }
  const contaClima = (m: Map<string, TipoClima>, t: TipoClima) => [...m.values()].filter(v => v === t).length;

  // 04 / 05 ─ Efetivo e horas.
  const pessoasDia = new Map<string, number>();
  const equipDia = new Map<string, number>();
  const funcoes = new Map<string, { grupo: 'MOD' | 'MOI'; soma: number; porDia: Map<string, number>; hh: number }>();
  const equips = new Map<string, { soma: number; porDia: Map<string, number> }>();
  const efetivoMes = new Map<string, { mod: number; moi: number; eq: number; datas: Set<string> }>();
  const horasMes = new Map<string, { mod: number; moi: number; eq: number }>();
  let somaMod = 0, somaMoi = 0, somaEq = 0, hhMod = 0, hhMoi = 0, hhEstimadas = 0, horasEq = 0;
  let perfLiquida = 0, perfAlmoco = 0, perfImpactada = 0, perfHmLiquida = 0, perfHmImpactada = 0, rdosImpactoSemEfetivo = 0;
  const perfMes = new Map<string, Perf>();
  const novoPerf = (): Perf => ({ liquida: 0, impactada: 0, hmLiquida: 0, hmImpactada: 0 });

  for (const x of rdos) {
    const mes = x.dia.slice(0, 7);
    let em = efetivoMes.get(mes);
    if (!em) { em = { mod: 0, moi: 0, eq: 0, datas: new Set() }; efetivoMes.set(mes, em); }
    em.datas.add(x.dia);
    let hm = horasMes.get(mes);
    if (!hm) { hm = { mod: 0, moi: 0, eq: 0 }; horasMes.set(mes, hm); }

    let pessoasRdo = 0, hhRdo = 0;
    for (const w of x.r.workforce ?? []) {
      const qtd = Number(w.count) || 0;
      if (qtd <= 0) continue;
      const nome = (w.role ?? '').trim() || 'Sem função';
      const grupo = classificarFuncao(nome);
      const informadas = Number(w.totalHours) || 0;
      const hh = informadas > 0 ? informadas : qtd * HORAS_PADRAO_DIA;
      if (informadas <= 0) hhEstimadas += hh;
      pessoasRdo += qtd; hhRdo += hh;
      somar(pessoasDia, x.dia, qtd);
      if (grupo === 'MOD') { somaMod += qtd; hhMod += hh; em.mod += qtd; hm.mod += hh; }
      else { somaMoi += qtd; hhMoi += hh; em.moi += qtd; hm.moi += hh; }
      const chave = nome.toUpperCase();
      let f = funcoes.get(chave);
      if (!f) { f = { grupo, soma: 0, porDia: new Map(), hh: 0 }; funcoes.set(chave, f); }
      f.soma += qtd; f.hh += hh; somar(f.porDia, x.dia, qtd);
    }
    // Performance do RDO.
    const almoco = pessoasRdo * HORAS_ALMOCO_DIA;
    const liquida = Math.max(0, hhRdo - almoco);
    const horasImpacto = (x.r.occurrences ?? []).reduce((a, o) => a + (Number(o.impactTimeMinutes) || 0) / 60, 0);
    const equipRdo = (x.r.equipment ?? []).reduce((a, e) => a + Math.max(0, Number(e.count) || 0), 0);
    const jornadaLiquida = pessoasRdo > 0 ? liquida / pessoasRdo : HORAS_PADRAO_DIA - HORAS_ALMOCO_DIA;
    const horasPerdidas = Math.min(horasImpacto, jornadaLiquida);
    const impactada = horasPerdidas * pessoasRdo;
    const hmLiquida = equipRdo * jornadaLiquida;
    const hmImpactada = horasPerdidas * equipRdo;
    if (horasImpacto > 0 && pessoasRdo === 0 && equipRdo === 0) rdosImpactoSemEfetivo += 1;
    perfLiquida += liquida; perfAlmoco += Math.min(almoco, hhRdo); perfImpactada += impactada;
    perfHmLiquida += hmLiquida; perfHmImpactada += hmImpactada;
    const acc = perfMes.get(mes) ?? novoPerf();
    acc.liquida += liquida; acc.impactada += impactada; acc.hmLiquida += hmLiquida; acc.hmImpactada += hmImpactada;
    perfMes.set(mes, acc);

    for (const e of x.r.equipment ?? []) {
      const qtd = Number(e.count) || 0;
      if (qtd <= 0) continue;
      const nome = (e.name ?? '').trim() || 'Sem nome';
      somar(equipDia, x.dia, qtd);
      somaEq += qtd; em.eq += qtd;
      const h = Number(e.hoursOperated) || 0;
      horasEq += h; hm.eq += h;
      const chave = nome.toUpperCase();
      let q = equips.get(chave);
      if (!q) { q = { soma: 0, porDia: new Map() }; equips.set(chave, q); }
      q.soma += qtd; somar(q.porDia, x.dia, qtd);
    }
  }
  const nDatas = datas.size || 1;
  const maxMap = (m: Map<string, number>) => Math.max(0, ...m.values());
  const nomeBonito = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

  // 06 ─ Impactos.
  const porClass = new Map<string, ContagemHoras>();
  const porResp = new Map<CanonicalEligibility, ContagemHoras>();
  const porMesImp = new Map<string, ContagemHoras>();
  const total: ContagemHoras = { quantidade: 0, horas: 0 };
  let semDuracao = 0;
  const add = <K,>(m: Map<K, ContagemHoras>, k: K, h: number) => {
    const c = m.get(k) ?? { quantidade: 0, horas: 0 };
    c.quantidade += 1; c.horas += h; m.set(k, c);
  };
  for (const x of rdos) {
    for (const o of x.r.occurrences ?? []) {
      const h = (Number(o.impactTimeMinutes) || 0) / 60;
      if (h <= 0) semDuracao += 1;
      total.quantidade += 1; total.horas += h;
      add(porClass, resolveRegisteredCategory(o.category, registrados) || UNCLASSIFIED_LABEL, h);
      add(porResp, normalizeEligibility(o.eligibility), h);
      add(porMesImp, x.dia.slice(0, 7), h);
    }
  }
  const ordenarHoras = <T extends ContagemHoras>(a: T, b: T) => b.horas - a.horas || b.quantidade - a.quantidade;

  const orcamento = calcularOrcamento(rdos, meses, input.dimensoes ?? {}, input.obras);

  return {
    totalRdos: rdos.length,
    diasDeObra: diasObra.size,
    datasComRdo: datas.size,
    diasUteisSemRdo: [...semRdoMes.values()].reduce((a, b) => a + b, 0),
    rdosPorMes: meses.map(m => ({ mes: m, rdos: rdosMes.get(m) ?? 0, diasDeObra: diasObraMes.get(m)?.size ?? 0, diasUteisSemRdo: semRdoMes.get(m) ?? 0 })),
    pluviometria: {
      porMes: porMesChuva,
      serie,
      acumuladoMm: round([...mediaDia.values()].reduce((a, b) => a + b, 0), 1),
      mediaMm: round(serie.length ? serie.reduce((a, p) => a + p.mm, 0) / serie.length : 0, 1),
      diasComChuva: [...mediaDia.values()].filter(v => v > 0).length,
      maiorMm: round(maiorMm, 1),
      maiorDia,
      diasInformados: mediaDia.size,
    },
    clima: TIPOS_CLIMA.map(tipo => ({ tipo, manha: contaClima(climaManha, tipo), tarde: contaClima(climaTarde, tipo) })),
    efetivo: {
      mediaPessoas: round((somaMod + somaMoi) / nDatas, 1),
      mediaMod: round(somaMod / nDatas, 1),
      mediaMoi: round(somaMoi / nDatas, 1),
      mediaEquipamentos: round(somaEq / nDatas, 1),
      picoPessoas: maxMap(pessoasDia),
      picoEquipamentos: maxMap(equipDia),
      porMes: meses.map(m => {
        const e = efetivoMes.get(m);
        const n = e?.datas.size || 1;
        return { mes: m, mod: round((e?.mod ?? 0) / n, 1), moi: round((e?.moi ?? 0) / n, 1), equipamentos: round((e?.eq ?? 0) / n, 1) };
      }),
      funcoes: [...funcoes].map(([nome, f]) => ({ nome: nomeBonito(nome), grupo: f.grupo, media: round(f.soma / nDatas, 1), pico: maxMap(f.porDia) }))
        .sort((a, b) => b.media - a.media),
      equipamentos: [...equips].map(([nome, q]) => ({ nome: nomeBonito(nome), media: round(q.soma / nDatas, 1), pico: maxMap(q.porDia) }))
        .sort((a, b) => b.media - a.media),
    },
    horas: {
      hh: round(hhMod + hhMoi, 1),
      hhMod: round(hhMod, 1),
      hhMoi: round(hhMoi, 1),
      hhEstimadas: round(hhEstimadas, 1),
      horasEquipamento: round(horasEq, 1),
      porMes: meses.map(m => {
        const h = horasMes.get(m);
        return { mes: m, mod: round(h?.mod ?? 0, 1), moi: round(h?.moi ?? 0, 1), equipamentos: round(h?.eq ?? 0, 1) };
      }),
      funcoes: [...funcoes].map(([nome, f]) => ({ nome: nomeBonito(nome), grupo: f.grupo, hh: round(f.hh, 1) })).sort((a, b) => b.hh - a.hh),
    },
    performance: {
      hhLiquida: round(perfLiquida, 1),
      hhAlmoco: round(perfAlmoco, 1),
      hhImpactada: round(perfImpactada, 1),
      hhProdutiva: round(perfLiquida - perfImpactada, 1),
      hmLiquida: round(perfHmLiquida, 1),
      hmImpactada: round(perfHmImpactada, 1),
      horasLiquidas: round(perfLiquida + perfHmLiquida, 1),
      horasProdutivas: round(perfLiquida + perfHmLiquida - perfImpactada - perfHmImpactada, 1),
      indice: indicePerf({ liquida: perfLiquida, impactada: perfImpactada, hmLiquida: perfHmLiquida, hmImpactada: perfHmImpactada }),
      rdosImpactoSemEfetivo,
      porMes: meses.map(m => {
        const p = perfMes.get(m) ?? novoPerf();
        return { mes: m, horasLiquidas: round(p.liquida + p.hmLiquida, 1), horasImpactadas: round(p.impactada + p.hmImpactada, 1), indice: indicePerf(p) };
      }),
    },
    orcamento,
    impactos: {
      total: { quantidade: total.quantidade, horas: round(total.horas, 1) },
      semDuracao,
      porClassificacao: [...porClass].map(([nome, c]) => ({ nome, quantidade: c.quantidade, horas: round(c.horas, 1) })).sort(ordenarHoras),
      porResponsabilidade: [...porResp].map(([nome, c]) => ({ nome, quantidade: c.quantidade, horas: round(c.horas, 1) })).sort(ordenarHoras),
      porMes: meses.map(m => ({ mes: m, quantidade: porMesImp.get(m)?.quantidade ?? 0, horas: round(porMesImp.get(m)?.horas ?? 0, 1) })),
    },
  };
};

// ─── Orçado × real ───────────────────────────────────────────────────────────

type RdoNoPeriodo = { r: RDOData; dia: string; obra: string };

/** Dias de segunda a sexta do mês AAAA-MM. */
const diasUteisDoMes = (mes: string): number => {
  const [y, m] = mes.split('-').map(Number);
  let n = 0;
  for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
    const w = new Date(y, m - 1, d).getDay();
    if (w >= 1 && w <= 5) n++;
  }
  return n;
};

/** Fração da jornada líquida do RDO perdida em impactos (mesma regra da performance). */
const fracaoPerdidaDoRdo = (r: RDOData): { fracao: number; jornadaLiquida: number } => {
  let pessoas = 0, hh = 0;
  for (const w of r.workforce ?? []) {
    const qtd = Number(w.count) || 0;
    if (qtd <= 0) continue;
    const informadas = Number(w.totalHours) || 0;
    pessoas += qtd; hh += informadas > 0 ? informadas : qtd * HORAS_PADRAO_DIA;
  }
  const liquida = Math.max(0, hh - pessoas * HORAS_ALMOCO_DIA);
  const jornadaLiquida = pessoas > 0 ? liquida / pessoas : HORAS_PADRAO_DIA - HORAS_ALMOCO_DIA;
  const horasImpacto = (r.occurrences ?? []).reduce((a, o) => a + (Number(o.impactTimeMinutes) || 0) / 60, 0);
  const fracao = jornadaLiquida > 0 ? Math.min(horasImpacto, jornadaLiquida) / jornadaLiquida : 0;
  return { fracao, jornadaLiquida };
};

const calcularOrcamento = (
  rdos: RdoNoPeriodo[],
  meses: string[],
  dimensoes: Record<string, DimensionItem[]>,
  obrasEscopo?: string[],
): OrcamentoRdo => {
  const mesesSet = new Set(meses);
  const nMeses = meses.length || 1;
  const obrasComRdo = new Set(rdos.map(x => x.obra));
  const obras = obrasEscopo?.length ? obrasEscopo : [...obrasComRdo];
  const temDimensoes = obras.some(o => (dimensoes[o]?.length ?? 0) > 0);
  const obrasSemDimensoes = obras.filter(o => obrasComRdo.has(o) && !(dimensoes[o]?.length)).length;

  type Acc = {
    nome: string; grupo: string; tipo: 'funcao' | 'equipamento'; semOrcamento: boolean;
    qtdOrcada: number; qtdReal: number; custoOrcado: number; custoReal: number; porDia: Map<string, number>;
    hhOrcadas: number; hhReais: number; hhLiquidas: number; hhImpacto: number; custoImpacto: number;
  };
  const linhas = new Map<string, Acc>();
  const linha = (chave: string, base: Pick<Acc, 'nome' | 'grupo' | 'tipo' | 'semOrcamento'>) => {
    let a = linhas.get(chave);
    if (!a) {
      a = { ...base, qtdOrcada: 0, qtdReal: 0, custoOrcado: 0, custoReal: 0, porDia: new Map(), hhOrcadas: 0, hhReais: 0, hhLiquidas: 0, hhImpacto: 0, custoImpacto: 0 };
      linhas.set(chave, a);
    }
    return a;
  };
  const tipoDoGrupo = (g: string): 'funcao' | 'equipamento' => (g === 'EQUIP' ? 'equipamento' : 'funcao');
  const chaveDim = (obra: string, item: DimensionItem) => `${tipoDoGrupo(item.group)}|${item.normalizedName || normalizeItemName(item.name)}`;

  // Orçado: plano mensal dos itens MOD/MOI/EQUIP das obras do escopo.
  for (const obra of obras) {
    for (const item of dimensoes[obra] ?? []) {
      if (item.group !== 'MOD' && item.group !== 'MOI' && item.group !== 'EQUIP') continue;
      const a = linha(chaveDim(obra, item), { nome: item.name, grupo: item.group, tipo: tipoDoGrupo(item.group), semOrcamento: false });
      for (const pm of item.monthlyPlan ?? []) {
        if (!mesesSet.has(pm.monthKey)) continue;
        const q = Number(pm.quantity) || 0;
        a.qtdOrcada += q;
        a.custoOrcado += q * (Number(item.monthlyUnitCost) || 0);
        a.hhOrcadas += q * diasUteisDoMes(pm.monthKey) * HORAS_PADRAO_DIA;
      }
    }
  }

  // Real: soma das quantidades por obra × mês × item, ÷ dias com RDO da obra no mês.
  const diasObraMes = new Map<string, Set<string>>();
  const somaObraMes = new Map<string, { a: Acc; custo: number; soma: number; liq: number; imp: number }>(); // obra|mes|chave
  for (const x of rdos) {
    const { fracao, jornadaLiquida } = fracaoPerdidaDoRdo(x.r);
    const mes = x.dia.slice(0, 7);
    const om = `${x.obra}|${mes}`;
    if (!diasObraMes.has(om)) diasObraMes.set(om, new Set());
    diasObraMes.get(om)!.add(x.dia);
    const itensObra = dimensoes[x.obra] ?? [];
    const registrar = (nomeRdo: string, qtd: number, equipamento: boolean, horas: number, liquidas: number) => {
      const norm = normalizeItemName(nomeRdo);
      const dim = norm ? findDimensionItemForRdoItem(norm, itensObra) : null;
      let a: Acc;
      let custo = 0;
      if (dim) {
        a = linha(chaveDim(x.obra, dim), { nome: dim.name, grupo: dim.group, tipo: tipoDoGrupo(dim.group), semOrcamento: false });
        custo = Number(dim.monthlyUnitCost) || 0;
      } else {
        const tipo = equipamento ? 'equipamento' : 'funcao';
        const nome = nomeRdo.trim() || (equipamento ? 'Sem nome' : 'Sem função');
        a = linha(`${tipo}|${norm}|rdo`, { nome: nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase(), grupo: equipamento ? 'EQUIP' : classificarFuncao(nome), tipo, semOrcamento: true });
      }
      somar(a.porDia, x.dia, qtd);
      a.hhReais += horas; a.hhLiquidas += liquidas; a.hhImpacto += liquidas * fracao;
      const k = `${om}|${a.tipo}|${a.nome}|${a.semOrcamento}`;
      const s = somaObraMes.get(k) ?? { a, custo, soma: 0, liq: 0, imp: 0 };
      s.soma += qtd; s.liq += liquidas; s.imp += liquidas * fracao; somaObraMes.set(k, s);
    };
    for (const w of x.r.workforce ?? []) {
      const q = Number(w.count) || 0;
      if (q <= 0) continue;
      const informadas = Number(w.totalHours) || 0;
      const hh = informadas > 0 ? informadas : q * HORAS_PADRAO_DIA;
      registrar(w.role ?? '', q, false, hh, Math.max(0, hh - q * HORAS_ALMOCO_DIA));
    }
    for (const e of x.r.equipment ?? []) {
      const q = Number(e.count) || 0;
      if (q > 0) registrar(e.name ?? '', q, true, q * jornadaLiquida, q * jornadaLiquida);
    }
  }
  // Real (qtd. e R$) e R$ de impacto: custo real do recurso na obra e mês × parte das horas perdida.
  const improdMes = new Map<string, number>();
  let improdMaoDeObra = 0, improdEquip = 0;
  for (const [k, v] of somaObraMes) {
    const [obra, mes] = k.split('|');
    const media = v.soma / (diasObraMes.get(`${obra}|${mes}`)?.size || 1);
    const custoReal = media * v.custo;
    v.a.qtdReal += media;
    v.a.custoReal += custoReal;
    const impacto = v.liq > 0 ? custoReal * (v.imp / v.liq) : 0;
    if (impacto <= 0) continue;
    v.a.custoImpacto += impacto;
    if (v.a.tipo === 'funcao') improdMaoDeObra += impacto; else improdEquip += impacto;
    somar(improdMes, mes, impacto);
  }

  const fechar = (tipo: 'funcao' | 'equipamento') => [...linhas.values()]
    .filter(a => a.tipo === tipo)
    .map(a => ({
      nome: a.nome,
      grupo: a.grupo,
      qtdOrcada: round(a.qtdOrcada / nMeses, 1),
      qtdReal: round(a.qtdReal / nMeses, 1),
      pico: Math.max(0, ...a.porDia.values()),
      custoOrcado: round(a.custoOrcado, 2),
      custoReal: round(a.custoReal, 2),
      gap: round(a.custoReal - a.custoOrcado, 2),
      semOrcamento: a.semOrcamento,
      hhOrcadas: round(a.hhOrcadas, 1),
      hhReais: round(a.hhReais, 1),
      hhLiquidas: round(a.hhLiquidas, 1),
      hhImpacto: round(a.hhImpacto, 1),
      custoImpacto: round(a.custoImpacto, 2),
      performance: a.hhLiquidas > 0 ? round((a.hhLiquidas - a.hhImpacto) / a.hhLiquidas, 4) : null,
    }))
    .sort((x, y) => Math.max(y.custoOrcado, y.custoReal) - Math.max(x.custoOrcado, x.custoReal) || y.qtdReal - x.qtdReal);
  const totalizar = (ls: LinhaOrcamento[]) => {
    const custoOrcado = ls.reduce((s, l) => s + l.custoOrcado, 0);
    const custoReal = ls.reduce((s, l) => s + l.custoReal, 0);
    return { custoOrcado: round(custoOrcado, 2), custoReal: round(custoReal, 2), gap: round(custoReal - custoOrcado, 2) };
  };
  const funcoes = fechar('funcao');
  const equipamentos = fechar('equipamento');
  return {
    temDimensoes,
    obrasSemDimensoes,
    funcoes,
    equipamentos,
    totalFuncoes: totalizar(funcoes),
    totalEquipamentos: totalizar(equipamentos),
    improdutividade: {
      custo: round(improdMaoDeObra + improdEquip, 2),
      maoDeObra: round(improdMaoDeObra, 2),
      equipamentos: round(improdEquip, 2),
      porMes: meses.map(m => ({ mes: m, custo: round(improdMes.get(m) ?? 0, 2) })),
    },
  };
};
