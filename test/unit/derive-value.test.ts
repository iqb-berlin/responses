import { Response } from '@iqbspecs/response/response.interface';
import { CodingRule, VariableCodingData } from '@iqbspecs/coding-scheme';
import { deriveValue } from '../../src/derive/derive-value';
import { CodingFactory, CodingSchemeFactory } from '../../src';

const solverRef = (name: string): string => `\${${name}}`;
const solverFragmentRef = (name: string, index: number): string => `\${${name}[${index}]}`;

describe('deriveValue', () => {
  test('propagates UNSET status by precedence and keeps subform', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SUM_SCORE',
      deriveSources: ['v1', 'v2'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'UNSET',
      subform: 'S1'
    } as Response;
    const r2: Response = {
      id: 'v2',
      value: null,
      status: 'VALUE_CHANGED',
      subform: 'S1'
    } as Response;

    const result = deriveValue([coding], coding, [r1, r2]);
    expect(result.status).toBe('UNSET');
    expect(result.subform).toBe('S1');
    expect(result.value).toBeNull();
  });

  test('maps NO_CODING to DERIVE_ERROR by precedence', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SUM_SCORE',
      deriveSources: ['v1'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'NO_CODING'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('returns PARTLY_DISPLAYED when all false states are partly displayed', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SUM_SCORE',
      deriveSources: ['v1', 'v2'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'DISPLAYED'
    } as Response;
    const r2: Response = {
      id: 'v2',
      value: null,
      status: 'NOT_REACHED'
    } as Response;

    const result = deriveValue([coding], coding, [r1, r2]);
    expect(result.status).toBe('PARTLY_DISPLAYED');
    expect(result.value).toBeNull();
  });

  test('returns same false status if all invalid sources share it', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SUM_SCORE',
      deriveSources: ['v1', 'v2'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'DISPLAYED'
    } as Response;
    const r2: Response = {
      id: 'v2',
      value: null,
      status: 'DISPLAYED'
    } as Response;

    const result = deriveValue([coding], coding, [r1, r2]);
    expect(result.status).toBe('DISPLAYED');
    expect(result.value).toBeNull();
  });

  test(
    'returns DERIVE_PENDING for non-manual/copy/unique/solver if any source is pending ' +
      'and all are eligible for pending-check',
    () => {
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['v1', 'v2'],
        codes: []
      } as VariableCodingData;

      const r1: Response = {
        id: 'v1',
        value: null,
        status: 'DERIVE_PENDING'
      } as Response;
      const r2: Response = {
        id: 'v2',
        value: null,
        status: 'CODING_COMPLETE'
      } as Response;

      const result = deriveValue([coding], coding, [r1, r2]);
      expect(result.status).toBe('DERIVE_PENDING');
      expect(result.value).toBeNull();
    }
  );

  test('MANUAL returns CODING_INCOMPLETE if all sources are INTENDED_INCOMPLETE', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'MANUAL',
      deriveSources: ['v1'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'INTENDED_INCOMPLETE'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('CODING_INCOMPLETE');
  });

  test('CONCAT_CODE uses ? for missing code and sorts when SORT is set', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'CONCAT_CODE',
      deriveSources: ['v1', 'v2'],
      sourceParameters: { processing: ['SORT'] },
      codes: []
    } as unknown as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'CODING_COMPLETE',
      code: 2
    } as Response;
    const r2: Response = {
      id: 'v2',
      value: null,
      status: 'CODING_COMPLETE'
    } as Response;

    const result = deriveValue([coding], coding, [r1, r2]);
    expect(result.status).toBe('VALUE_CHANGED');
    // sorted: "2" and "?" => "2" comes before "?"
    expect(result.value).toBe('2_?');
  });

  test('CONCAT_CODE includes code 0', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'CONCAT_CODE',
      deriveSources: ['v1'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'CODING_COMPLETE',
      code: 0
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe('0');
  });

  test('SUM_CODE sums codes and treats missing code as 0', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SUM_CODE',
      deriveSources: ['v1', 'v2'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'CODING_COMPLETE',
      code: 2
    } as Response;
    const r2: Response = {
      id: 'v2',
      value: null,
      status: 'CODING_COMPLETE'
    } as Response;

    const result = deriveValue([coding], coding, [r1, r2]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(2);
  });

  test.each<[Response['value'], CodingRule]>([
    [0, { method: 'NUMERIC_MATCH', parameters: ['0'] }],
    [false, { method: 'IS_FALSE' }],
    ['', { method: 'IS_EMPTY' }],
    [null, { method: 'IS_NULL' }]
  ])('COPY_VALUE preserves %j through derivation and coding', (value, rule) => {
    const source = CodingFactory.createCodingVariable('base');
    source.sourceParameters = { processing: ['TAKE_EMPTY_AS_VALID'] };
    const copy: VariableCodingData = {
      ...CodingFactory.createCodingVariable('copy'),
      sourceType: 'COPY_VALUE',
      deriveSources: ['base'],
      codes: [{
        id: 1,
        score: 1,
        type: 'FULL_CREDIT',
        ruleSets: [{ rules: [rule] }]
      }]
    };
    const answers = CodingSchemeFactory.code(
      [{ id: 'base', status: 'VALUE_CHANGED', value }], [source, copy]
    );
    expect(answers.find(r => r.id === 'copy')).toMatchObject({
      value, status: 'CODING_COMPLETE', code: 1, score: 1
    });
  });

  test('COPY_VALUE deep clones object value', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'COPY_VALUE',
      deriveSources: ['v1'],
      codes: []
    } as VariableCodingData;

    const arr = [1, 2, 3];
    const r1: Response = {
      id: 'v1',
      value: arr,
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toEqual([1, 2, 3]);
    expect(result.value).not.toBe(arr);
  });

  test('UNIQUE_VALUES returns false if duplicates exist', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'UNIQUE_VALUES',
      deriveSources: ['v1', 'v2'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 'x',
      status: 'CODING_COMPLETE'
    } as Response;
    const r2: Response = {
      id: 'v2',
      value: 'x',
      status: 'CODING_COMPLETE'
    } as Response;

    const result = deriveValue([coding], coding, [r1, r2]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(false);
  });

  test('SUM_SCORE returns DERIVE_ERROR if a declared source response is missing', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SUM_SCORE',
      deriveSources: ['v1', 'v2'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: null,
      status: 'CODING_COMPLETE',
      score: 1
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns DERIVE_ERROR if expression evaluates to non-finite number', () => {
    const v1 = CodingFactory.createCodingVariable('ID_1');
    v1.alias = 'v1';
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${v1} / 0`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 1,
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns VALUE_CHANGED for an explicit null result', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: [],
      sourceParameters: {
        solverExpression: 'false ? 1 : null',
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const result = deriveValue([coding], coding, []);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBeNull();
  });

  test.each([
    ['NaN', '0 / 0'],
    ['positive infinity', '1 / 0'],
    ['negative infinity', '-1 / 0'],
    ['boolean', 'true'],
    ['string', '"text"'],
    ['object', '{ value: 1 }']
  ])('SOLVER returns DERIVE_ERROR for a %s result', (_label, solverExpression) => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: [],
      sourceParameters: {
        solverExpression,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const result = deriveValue([coding], coding, []);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns DERIVE_ERROR if expression uses var not in deriveSources', () => {
    const v2 = CodingFactory.createCodingVariable('ID_1');
    v2.alias = 'v2';
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${v2} + 1'`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 1,
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns DERIVE_ERROR if source value is array', () => {
    const v1 = CodingFactory.createCodingVariable('ID_1');
    v1.alias = 'v1';
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${v1} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: [1],
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER keeps array source value as DERIVE_ERROR even with non-numeric default policy', () => {
    const v1 = CodingFactory.createCodingVariable('ID_1');
    v1.alias = 'v1';
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:ERROR:5')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: [1],
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns DERIVE_ERROR for empty source value without explicit policy', () => {
    const v1 = CodingFactory.createCodingVariable('ID_1');
    v1.alias = 'v1';
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${v1} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER rejects empty policy segment after separator', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '1',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER rejects omitted empty policy before non-numeric policy', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1::INC')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 'abc',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER can replace empty source value with explicit numeric default', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:0')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(1);
  });

  test('SOLVER returns CODING_INCOMPLETE for empty source value with INC policy', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:INC')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('CODING_INCOMPLETE');
    expect(result.value).toBeNull();
  });

  test('SOLVER keeps non-numeric source value as DERIVE_ERROR when only empty default is set', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:0')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 'abc',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER can replace non-numeric source value with second-position numeric default', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:ERROR:5')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 'abc',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(6);
  });

  test('SOLVER returns CODING_INCOMPLETE for non-numeric source value with second-position INC policy', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1:0:INC')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 'abc',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('CODING_INCOMPLETE');
    expect(result.value).toBeNull();
  });

  test('SOLVER can use numeric fragments from source variable fragmenting', () => {
    const source = CodingFactory.createCodingVariable('01');
    source.alias = 'FORMEL';
    source.fragmenting = '\\\\frac\\{?(\\d+)\\}?\\{?(\\d+)\\}?';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['01'],
      sourceParameters: {
        solverExpression: `${solverFragmentRef('FORMEL', 1)} - 2 * ${solverFragmentRef('FORMEL', 0)}`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: '01',
      value: '\\frac{21}{42}',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(0);
  });

  test('SOLVER keeps whole-variable placeholders backwards compatible beside fragments', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(\\d+)';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1')} + ${solverFragmentRef('v1', 0)}`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(6);
  });

  test('SOLVER returns DERIVE_ERROR if a referenced fragment is missing', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(\\d+)-(\\d+)';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverFragmentRef('v1', 2)} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3-4',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns DERIVE_ERROR if a referenced fragment is not numeric', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(\\d+)-([A-Z]+)';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverFragmentRef('v1', 1)} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3-ABC',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER returns DERIVE_ERROR if source fragmenting is invalid', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverFragmentRef('v1', 0)} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER can replace missing fragment with explicit numeric default', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(\\d+)-(\\d+)';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1[2]:10')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3-4',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('VALUE_CHANGED');
    expect(result.value).toBe(11);
  });

  test('SOLVER keeps non-numeric fragment as DERIVE_ERROR when only empty default is set', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(\\d+)-([A-Z]+)';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1[1]:10')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3-ABC',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });

  test('SOLVER can apply second-position INC policy to non-numeric fragment', () => {
    const source = CodingFactory.createCodingVariable('v1');
    source.fragmenting = '(\\d+)-([A-Z]+)';

    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'SOLVER',
      deriveSources: ['v1'],
      sourceParameters: {
        solverExpression: `${solverRef('v1[1]:10:INC')} + 1`,
        processing: []
      },
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: '3-ABC',
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([source, coding], coding, [r1]);
    expect(result.status).toBe('CODING_INCOMPLETE');
    expect(result.value).toBeNull();
  });

  test('returns DERIVE_ERROR if sourceType is invalid', () => {
    const coding: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'toString' as unknown as VariableCodingData['sourceType'],
      deriveSources: ['v1'],
      codes: []
    } as VariableCodingData;

    const r1: Response = {
      id: 'v1',
      value: 1,
      status: 'VALUE_CHANGED'
    } as Response;

    const result = deriveValue([coding], coding, [r1]);
    expect(result.status).toBe('DERIVE_ERROR');
    expect(result.value).toBeNull();
  });
});
