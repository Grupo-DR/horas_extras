import { describe, expect, it } from 'vitest';
import { applyCostCenterMap, buildCostCenterMap, DEFAULT_CAROL_CC_MAP, resolveCarolCostCenter } from './carolCostCenters';
import { makePunch } from './clockinTestUtils';

describe('de-para CC da Carol → CC do Capital Humano', () => {
    it('usa o padrão e deixa como está o código sem tradução', () => {
        expect(resolveCarolCostCenter('1004')).toMatchObject({ costCenter: '10401', carolCostCenter: '1004', known: true });
        expect(resolveCarolCostCenter('3018.05')).toMatchObject({ costCenter: '301805', carolCostCenter: '301805' });
    });

    it('os ajustes de Configurações têm prioridade sobre o padrão', () => {
        const map = buildCostCenterMap([{ carolCode: '1004', costCenter: '105.01' }, { carolCode: '1009', costCenter: '10301' }]);
        expect(map['1004']).toBe('10501');
        expect(map['1009']).toBe('10301');
        expect(map['2028']).toBe(DEFAULT_CAROL_CC_MAP['2028']);
    });

    it('reaplica o de-para às batidas já importadas, recalculando a regional', () => {
        const map = buildCostCenterMap([{ carolCode: '2019', costCenter: '301903' }]);
        const [ajustada, igual] = applyCostCenterMap([
            makePunch({ carolCostCenter: '2019', costCenter: '2019', regional: 'Outros' }),
            makePunch({ carolCostCenter: '1004', costCenter: '10401' }),
        ], map);
        expect(ajustada).toMatchObject({ costCenter: '301903', carolCostCenter: '2019', regional: 'Regional 02' });
        expect(igual.costCenter).toBe('10401');
    });
});
