import { describe, it, expect } from 'vitest';
import { buildRmDirectory, matchRmEmployee, normalizePersonName, RmEmployeeRecord } from './rmEmployees';
import { auditPunches, summarizeAudit } from './clockinAudit';
import { makePunch } from './clockinTestUtils';
import { HeadcountRecord } from '../../types';

const hc = (overrides: Partial<HeadcountRecord>): HeadcountRecord => ({
    dataInicio: '2026-01-01',
    dataFim: '2026-12-31',
    chapa: '100',
    centroCusto: '3019.03',
    distribuicao: 1,
    nome: 'Fulano de Tal',
    ...overrides
});

const rmEmp = (overrides: Partial<RmEmployeeRecord>): RmEmployeeRecord => ({
    chapa: '1533',
    nome: 'FULANO DE TAL',
    cpf: '11111111111',
    funcao: 'Oficial',
    codCCusto: '2018',
    dataAdmissao: '2020-01-01',
    dataDemissao: null,
    ...overrides
});

const codes = (p: { alerts: Array<{ code: string }> }) => p.alerts.map(a => a.code);

describe('rmEmployees', () => {
    it('normaliza nomes sem acento, caixa e partículas', () => {
        expect(normalizePersonName('José  da Silva Júnior')).toBe('jose silva junior');
        expect(normalizePersonName('JOSE SILVA JUNIOR')).toBe('jose silva junior');
    });

    it('prefere o headcount vigente com maior alocação', () => {
        const directory = buildRmDirectory([
            hc({ centroCusto: '3018.06', distribuicao: 0.3 }),
            hc({ centroCusto: '3019.03', distribuicao: 0.7 }),
            hc({ centroCusto: '3044.01', dataInicio: '2025-01-01', dataFim: '2025-12-31' })
        ], [], '2026-10-15');
        expect(matchRmEmployee({ cpf: '9', name: 'Fulano De Tal' }, directory)).toMatchObject({
            status: 'MATCHED',
            by: 'NOME',
            employee: { chapa: '100', costCenter: '301903', source: 'HEADCOUNT' }
        });
    });

    it('completa com o cadastro global e marca homônimos', () => {
        const directory = buildRmDirectory([], [
            { chapa: '1', nome: 'Maria Souza', funcao: 'Ajudante', costCenter: '301806' },
            { chapa: '2', nome: 'MARIA SOUZA', funcao: 'Oficial', costCenter: '301903' },
            { chapa: '3', nome: 'Joao Lima', funcao: 'Motorista', costCenter: '301903' }
        ], '2026-10-15');
        expect(matchRmEmployee({ cpf: '', name: 'Maria Souza' }, directory)).toEqual({ status: 'AMBIGUOUS', candidates: 2 });
        expect(matchRmEmployee({ cpf: '', name: 'João Lima' }, directory).employee).toMatchObject({ chapa: '3', source: 'CADASTRO' });
        expect(matchRmEmployee({ cpf: '', name: 'Ninguém' }, directory).status).toBe('NOT_FOUND');
    });

    it('cruza pelo CPF antes do nome e escolhe a chapa ativa em readmissões', () => {
        const directory = buildRmDirectory([], [{ chapa: '999', nome: 'Fulano de Tal', funcao: 'X', costCenter: '301806' }], '2026-10-15', [
            rmEmp({ chapa: '800', dataDemissao: '2022-03-01' }),
            rmEmp({ chapa: '1533', dataDemissao: null })
        ]);
        expect(matchRmEmployee({ cpf: '11111111111', name: 'Outro Nome' }, directory)).toMatchObject({
            status: 'MATCHED',
            by: 'CPF',
            employee: { chapa: '1533', source: 'RM', costCenter: '2018' }
        });
    });

    it('resume a cobertura do cruzamento com o RM (pelo CPF e pelo nome)', () => {
        const directory = buildRmDirectory([], [
            { chapa: '1', nome: 'Fulano de Tal', funcao: 'Oficial', costCenter: '3019.03' },
            { chapa: '2', nome: 'Beltrano', funcao: 'Analista', costCenter: '106.01' }
        ], '2026-10-15', [rmEmp({ cpf: '33333333333', nome: 'Ciclano', codCCusto: '2019' })]);
        const audited = auditPunches([
            makePunch({ costCenter: '301806', carolCostCenter: '301806' }),
            makePunch({ name: 'Beltrano', cpf: '2', costCenter: '1001', carolCostCenter: '1001' }),
            makePunch({ name: 'Ciclano', cpf: '33333333333', costCenter: '301903', carolCostCenter: '301903' }),
        ], { rmDirectory: directory });
        expect(summarizeAudit(audited).rmCoverage).toMatchObject({ matched: 3, matchedByCpf: 1 });
    });

    it('compara cada batida com o headcount vigente na data, aceitando qualquer CC do rateio', () => {
        // Pessoa achada pelo CPF no RM (CC atual 2044 = Pera Férrea), mas que em setembro estava
        // rateada entre 3019.03 e 3018.06 e em outubro passou para 3044.01.
        const directory = buildRmDirectory([
            hc({ chapa: '1533', centroCusto: '3019.03', distribuicao: 0.7, dataInicio: '2026-09-01', dataFim: '2026-09-30' }),
            hc({ chapa: '1533', centroCusto: '3018.06', distribuicao: 0.3, dataInicio: '2026-09-01', dataFim: '2026-09-30' }),
            hc({ chapa: '1533', centroCusto: '3044.01', distribuicao: 1, dataInicio: '2026-10-01', dataFim: '2026-12-31' })
        ], [], '2026-10-15', [rmEmp({ codCCusto: '2044' })]);

        const [sepMain, sepShared, sepOther, octMoved, octOld] = auditPunches([
            makePunch({ costCenter: '301903', carolCostCenter: '301903', punchedAt: '2026-09-10T07:00' }),
            makePunch({ costCenter: '301806', carolCostCenter: '301806', punchedAt: '2026-09-11T07:00' }),
            makePunch({ costCenter: '304701', carolCostCenter: '304701', punchedAt: '2026-09-12T07:00' }),
            makePunch({ costCenter: '304401', carolCostCenter: '304401', punchedAt: '2026-10-05T07:00' }),
            makePunch({ costCenter: '301903', carolCostCenter: '301903', punchedAt: '2026-10-06T07:00' })
        ], { rmDirectory: directory });

        expect(sepMain.expectedCostCenters).toEqual({
            source: 'HEADCOUNT',
            allocations: [{ costCenter: '301903', share: 0.7 }, { costCenter: '301806', share: 0.3 }]
        });
        expect(sepShared.expectedCostCenters).toEqual(sepMain.expectedCostCenters);
        expect(sepOther.expectedCostCenters).toEqual(sepMain.expectedCostCenters);
        // Em outubro o headcount diz 3044.01.
        expect(octMoved.expectedCostCenters).toEqual({ source: 'HEADCOUNT', allocations: [{ costCenter: '304401', share: 1 }] });
        expect(octOld.expectedCostCenters).toEqual(octMoved.expectedCostCenters);
    });

    it('sem headcount na data, usa o CC atual do RM e avisa a fonte', () => {
        const directory = buildRmDirectory([], [], '2026-10-15', [rmEmp({ codCCusto: '301806' })]);
        const [punch] = auditPunches([makePunch({ costCenter: '301903', carolCostCenter: '301903' })], { rmDirectory: directory });
        expect(punch.expectedCostCenters).toEqual({ source: 'RM_ATUAL', allocations: [{ costCenter: '301806', share: 1 }] });
    });

    it('demissão no RM e CPF fora do RM não geram alerta', () => {
        const directory = buildRmDirectory([], [], '2026-10-15', [
            rmEmp({ cpf: '11111111111', codCCusto: '301806', dataDemissao: '2026-09-30' })
        ]);
        const [dismissed, missing] = auditPunches([
            makePunch({ cpf: '11111111111', punchedAt: '2026-10-01T07:00' }),
            makePunch({ cpf: '22222222222', name: 'Desconhecido', punchedAt: '2026-10-01T07:00' })
        ], { rmDirectory: directory });
        expect(dismissed.alerts.every(a => a.severity !== 'high')).toBe(true);
        expect(dismissed.rm?.employee?.dataDemissao).toBe('2026-09-30');
        expect(codes(missing)).toEqual(codes(dismissed));
        expect(missing.rm?.status).toBe('NOT_FOUND');
    });
});
