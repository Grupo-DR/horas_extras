import { describe, expect, it } from 'vitest';
import {
    belongsToLocation, buildFenceIndex, coordinatesFromAddress, fenceIssues, fenceSite, findFenceForPunch,
    normalizeLocationCode, normalizeLocationName, parseCarolLocations,
} from './locationFences';
import { ClockinLocationFence } from './clockinTypes';

const fence = (overrides: Partial<ClockinLocationFence> = {}): ClockinLocationFence => ({
    code: '01', name: 'São Roque', lat: -23.5737, lon: -47.0558, radius: 35, ...overrides,
});

describe('cercas por local', () => {
    it('normaliza código e descrição do local', () => {
        expect(normalizeLocationCode(' 001 ')).toBe('1');
        expect(normalizeLocationCode('0')).toBe('0');
        expect(normalizeLocationName('São Roque - SP')).toBe('sao roque');
        expect(normalizeLocationName('Obra Orlandia/SP')).toBe('obra orlandia');
        expect(normalizeLocationName('Solemar, Praia Grande - SP')).toBe('solemar praia grande');
    });

    it('liga a batida pelo código; sem código, pela descrição', () => {
        const index = buildFenceIndex([fence(), fence({ code: '011', name: 'Obra, Matão - SP' })]);
        expect(findFenceForPunch({ locationCode: '011', locationName: 'Matão' }, index)?.code).toBe('011');
        expect(findFenceForPunch({ locationCode: '1', locationName: 'x' }, index)?.code).toBe('01');
        expect(findFenceForPunch({ locationCode: '', locationName: 'SÃO ROQUE, SP' }, index)?.code).toBe('01');
        expect(findFenceForPunch({ locationCode: '099', locationName: 'São Roque' }, index)).toBeNull();
        expect(belongsToLocation({ locationCode: '011', locationName: 'Matão' }, { code: '11', name: 'Outro' })).toBe(true);
        expect(belongsToLocation({ locationCode: '', locationName: 'Matão - SP' }, { code: '', name: 'matão' })).toBe(true);
    });

    it('cerca sem coordenadas ou com raio inválido fica incompleta e não confere batidas', () => {
        expect(fenceIssues(fence({ lat: null, lon: null }))).toEqual(['NO_COORDINATES']);
        expect(fenceIssues(fence({ radius: 0 }))).toEqual(['INVALID_RADIUS']);
        expect(fenceSite(fence({ lat: null, lon: null }))).toBeNull();
        expect(fenceSite(fence())).toEqual({ name: 'São Roque', lat: -23.5737, lon: -47.0558, radius: 35 });
    });

    it('extrai as coordenadas do endereço, ignorando texto depois delas', () => {
        expect(coordinatesFromAddress('-20.638520, -47.915528, Singapore')).toEqual([-20.63852, -47.915528]);
        expect(coordinatesFromAddress('-23.955924122984836, -46.54646994656405')).toEqual([-23.955924122984836, -46.54646994656405]);
        expect(coordinatesFromAddress('SP-255, Araraquara')).toBeNull();
    });

    it('lê a planilha de Localizações da Carol', () => {
        const { fences, issues } = parseCarolLocations([
            ['Código', 'Descrição do local', 'Fuso horário', 'Endereço', 'Raio (em m)'],
            ['0029', 'Gerdau - MG', 'Brazil/East', '-20.543398, -43.744835', '2500'],
            ['013', 'Araraquara - SP', 'Brazil/East', 'SP-255, Araraquara', '10'],
            ['0029', 'Repetido', 'Brazil/East', '-1.0, -1.0', '10'],
            [null, null, null, null, null],
        ]);
        expect(fences).toEqual([
            { code: '0029', name: 'Gerdau - MG', lat: -20.543398, lon: -43.744835, radius: 2500, timezone: 'Brazil/East' },
            { code: '013', name: 'Araraquara - SP', lat: null, lon: null, radius: 10, timezone: 'Brazil/East' },
        ]);
        expect(issues.map(i => i.row)).toEqual([3, 4]);
    });

    it('recusa planilha fora do formato', () => {
        expect(() => parseCarolLocations([['Nome', 'Cidade']])).toThrow(/Localizações da Carol/);
    });
});
