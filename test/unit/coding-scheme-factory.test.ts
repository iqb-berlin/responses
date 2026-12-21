import { Response } from '@iqbspecs/response/response.interface';
import { VariableInfo } from '@iqbspecs/variable-info/variable-info.interface';
import {
  CodeData,
  SourceProcessingType,
  VariableCodingData
} from '@iqbspecs/coding-scheme';
import { CodingFactory, CodingSchemeFactory } from '../../src';
import { buildDependencyPlan, executeDependencyPlan } from '../../src/derive/dependency-plan';
import { applyDerivationsAndCoding } from '../../src/derive/derivation-traversal';

const solverRef = (name: string): string => `\${${name}}`;

describe('CodingSchemeFactory', () => {
  test('can be subclassed (covers instance property initialization)', () => {
    class TestFactory extends CodingSchemeFactory {}
    const f = new TestFactory();
    expect(f.variableCodings).toEqual([]);
  });

  describe('getVariableDependencyTree', () => {
    test('orders derived variables by dependency level', () => {
      const v1 = CodingFactory.createCodingVariable('v1');
      const v2 = CodingFactory.createCodingVariable('v2');

      const d1: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['v1'],
        codes: []
      } as VariableCodingData;

      const d2: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d2'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['d1', 'v2'],
        codes: []
      } as VariableCodingData;

      const tree = CodingSchemeFactory.getVariableDependencyTree([
        v1,
        v2,
        d1,
        d2
      ]);
      expect(tree.find(n => n.id === 'v1')?.level).toBe(0);
      expect(tree.find(n => n.id === 'd1')?.level).toBe(1);
      expect(tree.find(n => n.id === 'd2')?.level).toBe(2);
    });

    test('throws on circular dependencies', () => {
      const a: VariableCodingData = {
        ...CodingFactory.createCodingVariable('a'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['b'],
        codes: []
      } as VariableCodingData;

      const b: VariableCodingData = {
        ...CodingFactory.createCodingVariable('b'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['a'],
        codes: []
      } as VariableCodingData;

      expect(() => CodingSchemeFactory.getVariableDependencyTree([a, b])
      ).toThrow(/Circular dependency/);
    });
  });

  describe('partial dependency plans', () => {
    const coding = (id: string, ...sources: string[]): VariableCodingData => ({
      ...CodingFactory.createCodingVariable(id),
      sourceType: (['BASE', 'COPY_VALUE', 'SUM_SCORE'] as const)[sources.length],
      deriveSources: sources,
      codes: [{
        id: 1,
        score: 1,
        type: 'FULL_CREDIT',
        ruleSets: [{
          rules: [sources.length > 1 ?
            { method: 'NUMERIC_MATCH', parameters: ['2'] } : { method: 'MATCH', parameters: ['A'] }]
        }]
      }]
    });

    test.each([
      ['missing', 'Missing source'],
      ['state', 'Source without a value'],
      ['cycle', 'Circular dependency']
    ])('codes independent branches despite a %s dependency', (kind, diagnostic) => {
      const codings = [
        coding('downstream', 'broken', 'ok'), coding('total', 'ok', 'answer'),
        coding('ok', 'answer'), coding('answer'), coding('broken', 'other')
      ];
      if (kind === 'state') codings.push({ id: 'other', sourceType: 'BASE_NO_VALUE' });
      if (kind === 'cycle') codings.push(coding('other', 'broken'));
      expect(() => CodingSchemeFactory.getVariableDependencyTree(codings)).toThrow(diagnostic);
      const errors: unknown[] = [];
      const result = CodingSchemeFactory.code(
        [{ id: 'answer', status: 'VALUE_CHANGED', value: 'A' }], codings, { onError: e => errors.push(e) }
      );
      expect(errors).toHaveLength(1);
      expect(String(errors[0])).toContain(diagnostic);
      expect(result.find(r => r.id === 'ok')).toMatchObject({
        status: 'CODING_COMPLETE', value: 'A', code: 1, score: 1
      });
      expect(result.find(r => r.id === 'total')).toMatchObject({
        status: 'CODING_COMPLETE', value: 2, code: 1, score: 1
      });
      ['broken', 'downstream'].forEach(id => {
        expect(result.find(r => r.id === id)).toMatchObject({ status: 'DERIVE_ERROR', value: null });
      });
      if (kind === 'state') expect(result.some(r => r.id === 'other')).toBe(false);
    });

    test.each(['COPY_VALUE', 'SUM_SCORE'] as const)('rejects empty %s sources even alongside another failure', type => {
      const empty = { ...coding('empty'), sourceType: type };
      expect(() => CodingSchemeFactory.getVariableDependencyTree([empty])).toThrow('Missing source');
      const codings = [
        coding('total', 'ok', 'empty'), empty, coding('base'), coding('ok', 'base'),
        coding('missing', 'absent'), coding('pending', 'empty'), coding('manual', 'empty')
      ];
      const stale: Response = {
        id: 'pending', value: 'A', status: 'CODING_INCOMPLETE', code: 9, score: 4
      };
      const manual: Response = { ...stale, id: 'manual', status: 'CODING_COMPLETE' };
      const result = CodingSchemeFactory.code(
        [stale, manual, { id: 'base', value: 'A', status: 'VALUE_CHANGED' }], codings
      );
      ['empty', 'missing', 'total', 'pending'].forEach(id => {
        expect(result.find(r => r.id === id)).toEqual({ id, value: null, status: 'DERIVE_ERROR' });
      });
      expect(stale.score).toBe(4);
      expect(result.find(r => r.id === 'ok')?.score).toBe(1);
      expect(result.find(r => r.id === 'manual')).toEqual(manual);
    });

    test('preserves supplied codes and scores alongside mixed dependency errors', () => {
      const codings = [
        coding('ok', 'base'), coding('base'), coding('self', 'self'), coding('missing', 'gone'),
        coding('manual', 'gone'), coding('disabled', 'state'), { id: 'state', sourceType: 'BASE_NO_VALUE' as const }
      ];
      const manual: Response = {
        id: 'manual', status: 'CODING_COMPLETE', value: 'B', code: 7, score: 3
      };
      const result = CodingSchemeFactory.code([manual, { id: 'base', status: 'VALUE_CHANGED', value: 'A' }], codings);
      expect(result.find(r => r.id === 'manual')).toEqual(manual);
      expect(result.find(r => r.id === 'ok')?.code).toBe(1);
      expect(result.filter(r => r.status === 'DERIVE_ERROR').map(r => r.id).sort())
        .toEqual(['disabled', 'missing', 'self']);
    });

    test('accepts existing graph builders and falls back on unexpected builder errors', () => {
      const codings = [coding('base')];
      const plan = buildDependencyPlan(codings, CodingSchemeFactory.getVariableDependencyTree);
      expect(plan.varDependencies).toEqual(CodingSchemeFactory.getVariableDependencyTree(codings));
      expect(plan.globalDeriveError).toBe(false);
      const onError = jest.fn();
      const error = new Error('builder failed');
      expect(buildDependencyPlan(codings, () => { throw error; }, { onError }).globalDeriveError).toBe(true);
      expect(onError).toHaveBeenCalledWith(error);
    });
  });

  describe('deriveValue', () => {
    test('COPY_VALUE returns DERIVE_PENDING if any source is pending', () => {
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['v1'],
        codes: []
      } as VariableCodingData;

      const src: Response = {
        id: 'v1',
        value: null,
        status: 'DERIVE_PENDING'
      } as Response;

      const result = CodingSchemeFactory.deriveValue([coding], coding, [src]);
      expect(result.status).toBe('DERIVE_PENDING');
      expect(result.value).toBeNull();
    });

    test('SUM_CODE returns DERIVE_ERROR when a declared source response is missing', () => {
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'SUM_CODE',
        deriveSources: ['v1', 'v2'],
        codes: []
      } as VariableCodingData;

      const src: Response = {
        id: 'v1',
        value: null,
        status: 'CODING_COMPLETE',
        code: 2,
        score: 0
      } as Response;

      const result = CodingSchemeFactory.deriveValue([coding], coding, [src]);
      expect(result.status).toBe('DERIVE_ERROR');
      expect(result.value).toBeNull();
    });

    test('SOLVER returns DERIVE_ERROR if solver expression references sources not listed in deriveSources', () => {
      const dollar = '$';
      const leftBrace = '{';
      const rightBrace = '}';
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${dollar}${leftBrace}v1${rightBrace}+${dollar}${leftBrace}v2${rightBrace}`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const src1: Response = {
        id: 'v1',
        value: 1,
        status: 'VALUE_CHANGED'
      } as Response;

      const result = CodingSchemeFactory.deriveValue([coding], coding, [src1]);
      expect(result.status).toBe('DERIVE_ERROR');
    });

    test('UNIQUE_VALUES returns false if duplicates exist (with TO_NUMBER)', () => {
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'UNIQUE_VALUES',
        deriveSources: ['v1', 'v2'],
        sourceParameters: {
          processing: ['TO_NUMBER']
        },
        codes: []
      } as VariableCodingData;

      const r1: Response = {
        id: 'v1',
        value: '01',
        status: 'CODING_COMPLETE'
      } as Response;
      const r2: Response = {
        id: 'v2',
        value: 1,
        status: 'CODING_COMPLETE'
      } as Response;

      const result = CodingSchemeFactory.deriveValue([coding], coding, [
        r1,
        r2
      ]);
      expect(result.status).toBe('VALUE_CHANGED');
      expect(result.value).toBe(false);
    });
  });

  describe('validate', () => {
    test('detects RULE_PARAMETER_COUNT_MISMATCH', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_RANGE', parameters: ['0'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(p => p.type === 'RULE_PARAMETER_COUNT_MISMATCH')
      ).toBe(true);
    });

    test('detects RULE_REGEX_INVALID for invalid MATCH_REGEX pattern', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH_REGEX', parameters: ['['] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_REGEX_INVALID' && p.breaking
        )
      ).toBe(true);
    });

    test.each([[''], ['^Licht$\n'], ['^Licht$\r\n\r\n^Baum$'], ['\n\n']])(
      'warns once for empty regex alternatives in %j without changing existing scores', parameter => {
        const coding = CodingFactory.createCodingVariable('v');
        coding.codes = [{
          id: 1, score: 1, ruleSets: [{ rules: [{ method: 'MATCH_REGEX', parameters: [parameter] }] }]
        }];
        const problems = CodingSchemeFactory.validate([{ id: 'v', type: 'STRING' }], [coding]);
        expect(problems).toEqual([expect.objectContaining({
          type: 'RULE_PARAMETER_INVALID', breaking: false, variableId: 'v', code: '1'
        })]);
        expect(CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value: 'Wasser' }, coding).score).toBe(1);
      }
    );

    test('keeps literal spaces and explicit wildcard patterns valid and reports malformed regexes separately', () => {
      const coding = CodingFactory.createCodingVariable('v');
      const parameters = [' ', '.*', '^Licht$\n^Baum$'];
      coding.codes = [{ id: 1, ruleSets: [{ rules: [{ method: 'MATCH_REGEX', parameters }] }] }];
      const validate = () => CodingSchemeFactory.validate([{ id: 'v', type: 'STRING' }], [coding]);
      expect(validate()).toEqual([]);
      parameters.push('', '[');
      expect(validate()).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'RULE_PARAMETER_INVALID', breaking: false }),
        expect.objectContaining({ type: 'RULE_REGEX_INVALID', breaking: true })
      ]));
    });

    test('validates legacy property escapes using JavaScript without a Unicode flag', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];
      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          ruleSets: [
            {
              rules: [{ method: 'MATCH_REGEX', parameters: ['\\p{L}+'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(problems.some(p => p.type === 'RULE_REGEX_INVALID' && p.breaking))
        .toBe(false);
    });

    test.each<[string, boolean]>([
      ['-4,5', true], ['-4.5', true], ['.5', true], ['0', true], ['+45e-1', true],
      ['4foo', false], ['4.5,6', false], ['4\n5', false], ['', false], ['1e400', false]
    ])('validates and evaluates the same NUMERIC_MAX threshold %j', (threshold, valid) => {
      const coding = CodingFactory.createCodingVariable('v');
      coding.codes = [{
        id: 1, ruleSets: [{ rules: [{ method: 'NUMERIC_MAX', parameters: [threshold] }] }]
      }];
      const problems = CodingSchemeFactory.validate([{ id: 'v', type: 'number' }], [coding]);
      expect(problems.some(p => p.type === 'RULE_PARAMETER_INVALID' && p.breaking)).toBe(!valid);
      const result = CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value: -5 }, coding);
      expect(result.status).toBe(valid ? 'CODING_COMPLETE' : 'CODING_INCOMPLETE');
    });

    test.each<[string[], boolean]>([
      [['4foo'], false], [['3', '4\r\n5foo'], false], [['4\n'], false],
      [['3', '-4,5\n4.5'], true], [['0'], true]
    ])('validates every NUMERIC_MATCH parameter and line in %j', (parameters, valid) => {
      const coding = CodingFactory.createCodingVariable('v');
      coding.codes = [{ id: 1, ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters }] }] }];
      const problems = CodingSchemeFactory.validate([{ id: 'v', type: 'STRING' }], [coding]);
      expect(problems.some(p => p.type === 'RULE_PARAMETER_INVALID' && p.breaking)).toBe(!valid);
    });

    describe.each(['NUMERIC_RANGE', 'NUMERIC_FULL_RANGE'] as const)('%s bounds', method => {
      test.each<[string[], boolean]>([
        [['4,8', '4,2'], false], [['4.8', '4.2'], false], [['4foo', '5'], false],
        [['4,2', '4,8'], true], [['4.2', '4.8'], true], [['4,2', '4.8'], true]
      ])('validates and evaluates %j', (parameters, valid) => {
        const coding = CodingFactory.createCodingVariable('v');
        coding.codes = [{ id: 1, ruleSets: [{ rules: [{ method, parameters }] }] }];
        const problems = CodingSchemeFactory.validate([{ id: 'v', type: 'STRING' }], [coding]);
        expect(problems.some(p => p.type === 'RULE_NUMERIC_RANGE_INVALID' && p.breaking)).toBe(!valid);
        const result = CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value: '4,5' }, coding);
        expect(result.status).toBe(valid ? 'CODING_COMPLETE' : 'CODING_INCOMPLETE');
      });
    });

    test('detects RULE_PARAMETER_INVALID for non-numeric NUMERIC_MIN parameter', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_MIN', parameters: ['abc'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' && p.breaking
        )
      ).toBe(true);
    });

    test('detects RULE_NUMERIC_RANGE_INVALID for reversed NUMERIC_RANGE bounds', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_RANGE', parameters: ['10', '5'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_NUMERIC_RANGE_INVALID' && p.breaking
        )
      ).toBe(true);
    });

    test('detects RULE_NUMERIC_RANGE_INVALID for non-numeric range bounds', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_RANGE', parameters: ['abc', '10'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_NUMERIC_RANGE_INVALID' && p.breaking
        )
      ).toBe(true);
    });

    test('detects SOURCE_MISSING for base variable not in var info list', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];
      const coding = CodingFactory.createCodingVariable('v_missing');

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(p => p.type === 'SOURCE_MISSING' && p.breaking)
      ).toBe(true);
    });

    test('allows BASE to activate a VarInfo of type no-value', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'no-value' }
      ] as unknown as VariableInfo[];
      const coding = CodingFactory.createCodingVariable('v1');

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(false);
    });

    test('validates an activated no-value variable as a multiple string', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'no-value' }
      ] as unknown as VariableInfo[];
      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 0,
          label: '',
          type: 'INTENDED_INCOMPLETE',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [{
            ruleOperatorAnd: false,
            valueArrayPos: 0,
            rules: [{ method: 'IS_TRUE' }]
          }]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(p => [
          'INVALID_SOURCE',
          'RULE_PARAMETER_INVALID',
          'RULESET_VALUE_ARRAY_POS_INVALID'
        ].includes(p.type))
      ).toBe(false);
    });

    test.each(['string', 'INTEGER', 'NO_VALUE'] as const)('checks references to inactive %s sources', type => {
      const base = CodingFactory.createBaseCodingVariable('v', 'BASE_NO_VALUE');
      const info = [{ id: 'v', type }];
      expect(CodingSchemeFactory.validate(info, [base])).toEqual([]);
      expect(CodingSchemeFactory.validate([], [base])).toContainEqual(
        expect.objectContaining({ type: 'SOURCE_MISSING', variableId: 'v', breaking: true })
      );
      const copy: VariableCodingData = {
        ...CodingFactory.createCodingVariable('copy'), sourceType: 'COPY_VALUE', deriveSources: ['v']
      };
      const problems = CodingSchemeFactory.validate(info, [base, copy]).filter(p => p.breaking);
      expect(problems).toEqual([expect.objectContaining({ type: 'INVALID_SOURCE', variableId: 'copy' })]);
    });

    test.each([true, false])('accepts only the legacy negative position -1 (multiple=%s)', multiple => {
      const coding = CodingFactory.createCodingVariable('v');
      const set = { valueArrayPos: -1, rules: [{ method: 'MATCH' as const, parameters: ['A'] }] };
      coding.codes = [{ id: 1, ruleSets: [set] }];
      const validate = () => CodingSchemeFactory.validate([{ id: 'v', type: 'STRING', multiple }], [coding]);
      expect(validate()).toEqual([]);
      expect(set.valueArrayPos).toBe(-1);
      set.valueArrayPos = -2;
      expect(validate()).toContainEqual(
        expect.objectContaining({ type: 'RULESET_VALUE_ARRAY_POS_INVALID', breaking: true })
      );
      set.valueArrayPos = -1;
      set.rules[0].parameters = [];
      expect(validate()).toContainEqual(expect.objectContaining({ type: 'RULE_PARAMETER_COUNT_MISMATCH' }));
    });

    describe('base variables in VariableInfo 2.x spelling', () => {
      const codingWithRule = (rule: { method: string, parameters?: string[] }): VariableCodingData => {
        const coding = CodingFactory.createCodingVariable('v1');
        coding.codes = <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [{ ruleOperatorAnd: false, valueArrayPos: 0, rules: [rule] }]
          }
        ];
        return coding;
      };
      const ruleProblems = (type: string, rule: { method: string, parameters?: string[] }) => (
        CodingSchemeFactory.validate(
          [{ id: 'v1', type }] as unknown as VariableInfo[],
          [codingWithRule(rule)]
        ).filter(p => ['RULE_PARAMETER_INVALID', 'RULESET_VALUE_ARRAY_POS_INVALID'].includes(p.type))
      );

      test.each([
        ['INTEGER', { method: 'NUMERIC_MATCH', parameters: ['1'] }],
        ['NUMBER', { method: 'NUMERIC_MATCH', parameters: ['1'] }],
        ['BOOLEAN', { method: 'NUMERIC_MATCH', parameters: ['1'] }],
        ['STRING', { method: 'IS_TRUE' }],
        ['NO_VALUE', { method: 'IS_TRUE' }]
      ])('accepts %s like its 1.x spelling', (type, rule) => {
        expect(ruleProblems(type, rule)).toEqual([]);
      });

      test('still rejects numeric rules on ATTACHMENT', () => {
        expect(ruleProblems('ATTACHMENT', { method: 'NUMERIC_MATCH', parameters: ['1'] })).not.toEqual([]);
      });

      test('accepts BASE_NO_VALUE pointing to a VarInfo of type NO_VALUE', () => {
        const coding: VariableCodingData = {
          ...CodingFactory.createCodingVariable('v1'),
          sourceType: 'BASE_NO_VALUE'
        } as VariableCodingData;

        const problems = CodingSchemeFactory.validate(
          [{ id: 'v1', type: 'NO_VALUE' }] as unknown as VariableInfo[],
          [coding]
        );
        expect(problems.some(p => p.type === 'INVALID_SOURCE')).toBe(false);
      });
    });

    test('detects INVALID_SOURCE for duplicate coding ids', () => {
      const baseVars: VariableInfo[] = [] as unknown as VariableInfo[];
      const v1 = CodingFactory.createCodingVariable('v1');
      const v1dup = CodingFactory.createCodingVariable('v1');

      const problems = CodingSchemeFactory.validate(baseVars, [v1, v1dup]);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(true);
    });

    test('detects INVALID_SOURCE for duplicate aliases', () => {
      const baseVars: VariableInfo[] = [] as unknown as VariableInfo[];
      const v1: VariableCodingData = {
        ...CodingFactory.createCodingVariable('v1'),
        alias: 'a'
      } as VariableCodingData;
      const v2: VariableCodingData = {
        ...CodingFactory.createCodingVariable('v2'),
        alias: 'a'
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [v1, v2]);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(true);
    });

    test('allows a unique alias to match another variable id', () => {
      const baseVars: VariableInfo[] = [
        { id: '04', alias: '02', type: 'string' },
        { id: '02', alias: '05', type: 'string' }
      ] as unknown as VariableInfo[];
      const v1: VariableCodingData = {
        ...CodingFactory.createCodingVariable('04'),
        alias: '02'
      } as VariableCodingData;
      const v2: VariableCodingData = {
        ...CodingFactory.createCodingVariable('02'),
        alias: '05'
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [v1, v2]);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(false);
    });

    test('detects INVALID_SOURCE when an alias collides with a fallback public id', () => {
      const baseVars: VariableInfo[] = [
        { id: '02', type: 'string' },
        { id: '04', type: 'string' }
      ] as unknown as VariableInfo[];
      const technical02 = CodingFactory.createCodingVariable('02');
      delete technical02.alias;
      const public02: VariableCodingData = {
        ...CodingFactory.createCodingVariable('04'),
        alias: '02'
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(
        baseVars,
        [technical02, public02]
      );

      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(true);
    });

    test('allows an alias to match a BASE_NO_VALUE technical id', () => {
      const baseVars: VariableInfo[] = [
        { id: '02', type: 'no-value' },
        { id: '04', type: 'string' }
      ] as unknown as VariableInfo[];
      const technical02: VariableCodingData = {
        ...CodingFactory.createCodingVariable('02'),
        sourceType: 'BASE_NO_VALUE'
      } as VariableCodingData;
      delete technical02.alias;
      const public02: VariableCodingData = {
        ...CodingFactory.createCodingVariable('04'),
        alias: '02'
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(
        baseVars,
        [technical02, public02]
      );

      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(false);
    });

    test('allows a derived variable to shadow its base source id by alias', () => {
      const baseVars: VariableInfo[] = [
        { id: '01', type: 'string' }
      ] as unknown as VariableInfo[];
      const base = CodingFactory.createCodingVariable('01');
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d_1756129659039'),
        alias: '01',
        sourceType: 'COPY_VALUE',
        deriveSources: ['01']
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [base, derived]);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(false);
    });

    test('detects INVALID_SOURCE when an alias shadows a variable that is not a source', () => {
      const baseVars: VariableInfo[] = [
        { id: 'source', type: 'string' },
        { id: 'visible', type: 'string' }
      ] as unknown as VariableInfo[];
      const source = CodingFactory.createCodingVariable('source');
      const visible = CodingFactory.createCodingVariable('visible');
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('derived'),
        alias: 'visible',
        sourceType: 'COPY_VALUE',
        deriveSources: ['source']
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [
        source,
        visible,
        derived
      ]);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(true);
    });

    test('detects MORE_THAN_ONE_SOURCE for COPY_VALUE with multiple sources', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' },
        { id: 'v2' }
      ] as unknown as VariableInfo[];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['v1', 'v2'],
        codes: []
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(problems.some(p => p.type === 'MORE_THAN_ONE_SOURCE')).toBe(
        true
      );
      expect(
        problems.some(p => p.type === 'MORE_THAN_ONE_SOURCE' && !p.breaking)
      ).toBe(true);
    });

    test('detects VALUE_COPY_NOT_FROM_BASE when COPY_VALUE references derived var', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['v1', 'v1'],
        codes: []
      } as VariableCodingData;

      const copy: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d2'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['d1'],
        codes: []
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [derived, copy]);
      expect(problems.some(p => p.type === 'VALUE_COPY_NOT_FROM_BASE')).toBe(
        true
      );
    });

    test('detects ONLY_ONE_SOURCE for non-COPY derived variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['v1'],
        codes: []
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [derived]);
      expect(problems.some(p => p.type === 'ONLY_ONE_SOURCE')).toBe(true);
      expect(
        problems.some(p => p.type === 'ONLY_ONE_SOURCE' && !p.breaking)
      ).toBe(true);
    });

    test('detects RULESET_VALUE_ARRAY_POS_INVALID for invalid valueArrayPos string and negative numeric', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              valueArrayPos: 'NOPE',
              ruleOperatorAnd: false,
              rules: [{ method: 'IS_EMPTY' }]
            }
          ]
        },
        {
          id: 2,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              valueArrayPos: -1,
              ruleOperatorAnd: false,
              rules: [{ method: 'IS_EMPTY' }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULESET_VALUE_ARRAY_POS_INVALID' && p.breaking
        )
      ).toBe(true);
    });

    test('accepts numeric rules on string base variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('detects RULE_PARAMETER_INVALID for numeric rules on non-scalar base variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'attachment' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(true);
    });

    test('accepts numeric rules on boolean base variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'boolean' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('accepts boolean rules on numeric base variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'number' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'IS_TRUE' }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('accepts boolean rules on string base variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'IS_TRUE' }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('detects RULE_PARAMETER_INVALID for boolean rules on non-scalar base variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'attachment' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'IS_TRUE' }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(true);
    });

    test('accepts numeric rules on string derived variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' },
        { id: 'v2', type: 'string' }
      ] as unknown as VariableInfo[];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'CONCAT_CODE',
        deriveSources: ['v1', 'v2'],
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: false,
                rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('accepts boolean rules on numeric derived variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'number' },
        { id: 'v2', type: 'number' }
      ] as unknown as VariableInfo[];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['v1', 'v2'],
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: false,
                rules: [{ method: 'IS_TRUE' }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('accepts numeric rules on numeric derived variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'number' },
        { id: 'v2', type: 'number' }
      ] as unknown as VariableInfo[];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SUM_SCORE',
        deriveSources: ['v1', 'v2'],
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: false,
                rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('accepts numeric rules on boolean derived variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' },
        { id: 'v2', type: 'string' }
      ] as unknown as VariableInfo[];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'UNIQUE_VALUES',
        deriveSources: ['v1', 'v2'],
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: false,
                rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('accepts numeric rules when COPY_VALUE inherits a string source type', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' }
      ] as unknown as VariableInfo[];

      const baseCoding = CodingFactory.createCodingVariable('v1');
      baseCoding.codes = [];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['v1'],
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: false,
                rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [baseCoding, coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('detects RULE_PARAMETER_INVALID when COPY_VALUE inherits a non-scalar source type', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'attachment' }
      ] as unknown as VariableInfo[];

      const baseCoding = CodingFactory.createCodingVariable('v1');
      baseCoding.codes = [];

      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['v1'],
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: false,
                rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'] }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const problems = CodingSchemeFactory.validate(baseVars, [baseCoding, coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(true);
    });

    test('detects RULESET_VALUE_ARRAY_POS_INVALID for array references on single-value variables', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', multiple: false }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              valueArrayPos: 0,
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH', parameters: ['A'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULESET_VALUE_ARRAY_POS_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(true);
    });

    test('detects RULESET_VALUE_ARRAY_POS_INVALID for array positions outside known labels', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', multiple: true, valuePositionLabels: ['first'] }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              valueArrayPos: 1,
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH', parameters: ['A'] }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULESET_VALUE_ARRAY_POS_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(true);
    });

    test('detects RULE_PARAMETER_INVALID for fragment references without fragmenting', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH', parameters: ['A'], fragment: 0 }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(true);
    });

    test('accepts fragment -1 as any fragment when fragmenting is configured', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1', type: 'string' }
      ] as unknown as VariableInfo[];

      const coding = CodingFactory.createCodingVariable('v1');
      coding.fragmenting = '([0-9]+)-([A-Z]+)';
      coding.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH', parameters: ['A'], fragment: -1 }]
            }
          ]
        }
      ];

      const problems = CodingSchemeFactory.validate(baseVars, [coding]);
      expect(
        problems.some(
          p => p.type === 'RULE_PARAMETER_INVALID' &&
            p.breaking &&
            p.code === '1'
        )
      ).toBe(false);
    });

    test('detects INVALID_SOURCE for duplicate base variable ids in var info list', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' },
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const problems = CodingSchemeFactory.validate(baseVars, []);
      expect(
        problems.some(p => p.type === 'INVALID_SOURCE' && p.breaking)
      ).toBe(true);
    });

    test('emits VACANT for non-BASE_NO_VALUE variable with no codes and not copied', () => {
      const baseVars: VariableInfo[] = [
        { id: 'v1' }
      ] as unknown as VariableInfo[];

      const v1 = CodingFactory.createCodingVariable('v1');
      v1.codes = [];
      v1.sourceParameters = { processing: [] };

      const problems = CodingSchemeFactory.validate(baseVars, [v1]);
      expect(problems.some(p => p.type === 'VACANT')).toBe(true);
    });
  });

  describe('getBaseVarsList', () => {
    test('returns base variable aliases required for a derived variable (recursive) and de-duplicates', () => {
      const base1: VariableCodingData = {
        ...CodingFactory.createCodingVariable('ID_1'),
        alias: 'B1',
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const base2: VariableCodingData = {
        ...CodingFactory.createCodingVariable('ID_2'),
        alias: 'B2',
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const d1: VariableCodingData = {
        ...CodingFactory.createCodingVariable('D1'),
        alias: 'D1',
        sourceType: 'SUM_SCORE',
        deriveSources: ['ID_1', 'ID_2'],
        codes: []
      } as VariableCodingData;

      const d2: VariableCodingData = {
        ...CodingFactory.createCodingVariable('D2'),
        alias: 'D2',
        sourceType: 'SUM_SCORE',
        deriveSources: ['D1', 'ID_1'],
        codes: []
      } as VariableCodingData;

      const list = CodingSchemeFactory.getBaseVarsList(
        ['D2'],
        [base1, base2, d1, d2]
      );
      expect(new Set(list)).toEqual(new Set(['B1', 'B2']));
    });

    test('returns empty list for unknown aliases', () => {
      const list = CodingSchemeFactory.getBaseVarsList([], []);
      expect(list).toEqual([]);
    });
  });

  describe('recalculating derived responses', () => {
    const baseVariables = () => [CodingFactory.createCodingVariable('v'), CodingFactory.createCodingVariable('q')];

    const concatenation = (): VariableCodingData => ({
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'CONCAT_CODE',
      deriveSources: ['v', 'q'],
      codes: [{ id: 9, score: 4, ruleSets: [{ rules: [{ method: 'MATCH', parameters: ['0_1'] }] }] }]
    });

    const scoreSum = (...scores: number[]): VariableCodingData => ({
      ...CodingFactory.createCodingVariable('sum'),
      sourceType: 'SUM_SCORE',
      deriveSources: ['d', 'q'],
      codes: scores.map((score): CodeData => ({
        id: score,
        score,
        ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters: [String(score)] }] }]
      }))
    });

    const q: Response = {
      id: 'q', status: 'CODING_COMPLETE', value: 'B', code: 1, score: 1
    };

    test.each([
      ['CODING_ERROR', 'CODING_ERROR'],
      ['DERIVE_ERROR', 'DERIVE_ERROR'],
      ['CODING_INCOMPLETE', 'DERIVE_PENDING'],
      ['DERIVE_PENDING', 'DERIVE_PENDING'],
      ['INVALID', 'INVALID'],
      ['DISPLAYED', 'INVALID'],
      ['NOT_REACHED', 'INVALID'],
      ['UNSET', 'UNSET']
    ] as const)(
      'drops stale results when source %s leads to %s on recalculation', (status, expected) => {
        const codings = [...baseVariables(), concatenation()];
        const evaluate = (...previous: Response[]) => CodingSchemeFactory.code([
          { id: 'v', status, value: null }, q, ...previous
        ], codings).find(r => r.id === 'd');
        const stale: Response = {
          id: 'd', status: 'CODING_INCOMPLETE', value: '0_1', code: 9, score: 4
        };
        const complete: Response = { ...stale, status: 'CODING_COMPLETE' };
        expect(evaluate(complete)).toEqual(complete);
        expect(evaluate()).toEqual({ id: 'd', status: expected, value: null });
        expect(evaluate(stale)).toStrictEqual(evaluate());
        expect(stale.score).toBe(4);
      }
    );

    test('a reopened concatenation contributes zero to a partial sum when its new value is empty', () => {
      const sum = scoreSum(1);
      sum.sourceParameters = { processing: ['TAKE_EMPTY_AS_ZERO_IF_PARTIAL'] };
      const codings = [...baseVariables(), concatenation(), sum];
      const evaluate = (...previous: Response[]) => CodingSchemeFactory.code([
        { id: 'v', status: 'INVALID', value: null }, q, ...previous
      ], codings).find(r => r.id === 'sum');
      const fresh = evaluate();
      expect(fresh).toEqual({
        id: 'sum', status: 'CODING_COMPLETE', value: 1, code: 1, score: 1
      });
      expect(evaluate({
        id: 'd', status: 'CODING_INCOMPLETE', value: '0_1', code: 9, score: 4
      })).toStrictEqual(fresh);
    });

    test('a manual score contributes to the sum only while the manual result is complete', () => {
      const manual: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d'),
        sourceType: 'MANUAL',
        deriveSources: ['v', 'q'],
        codes: [{
          id: 9, score: 4, type: 'FULL_CREDIT', ruleSets: []
        }]
      };
      const codings = [...baseVariables(), manual, scoreSum(1, 5)];
      const evaluate = (...previous: Response[]) => CodingSchemeFactory.code([
        {
          id: 'v', status: 'CODING_COMPLETE', value: 'C', code: 0, score: 0
        },
        q,
        ...previous
      ], codings).find(r => r.id === 'sum');
      const complete: Response = {
        id: 'd', status: 'CODING_COMPLETE', value: null, code: 9, score: 4
      };
      expect(evaluate(complete)?.score).toBe(5);
      expect(evaluate()?.score).toBe(1);
      expect(evaluate({ ...complete, status: 'CODING_INCOMPLETE' })).toStrictEqual(evaluate());
    });

    test('a previous zero score does not keep a derivation pending after its source is coded', () => {
      const codings = [...baseVariables(), concatenation()];
      const pending = CodingSchemeFactory.code([
        { id: 'v', status: 'CODING_INCOMPLETE', value: 'C' },
        q,
        {
          id: 'd', status: 'CODING_INCOMPLETE', value: '1_1', score: 0
        }
      ], codings).filter(r => r.id === 'd');
      expect(pending[0].status).toBe('DERIVE_PENDING');

      const next = CodingSchemeFactory.code([
        {
          id: 'v', status: 'CODING_COMPLETE', value: 'C', code: 0, score: 0
        },
        q,
        ...pending
      ], codings);
      expect(next.find(r => r.id === 'd')).toEqual({
        id: 'd', status: 'CODING_COMPLETE', value: '0_1', code: 9, score: 4
      });
    });
  });

  describe('code', () => {
    test('does not score displayed empty responses as NUMERIC_MATCH zero', () => {
      const source = CodingFactory.createCodingVariable('v1');
      source.sourceParameters = {
        processing: [
          'TAKE_DISPLAYED_AS_VALUE_CHANGED',
          'TAKE_EMPTY_AS_VALID'
        ]
      };
      source.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: true,
              rules: [{ method: 'NUMERIC_MATCH', parameters: ['0'] }]
            }
          ]
        },
        {
          id: 0,
          score: 0,
          label: '',
          type: 'RESIDUAL_AUTO',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: []
        }
      ];

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: '', status: 'DISPLAYED' } as Response],
        [source]
      );

      const response = coded.find(r => r.id === 'v1');
      expect(response?.status).toBe('CODING_COMPLETE');
      expect(response?.code).toBe(0);
      expect(response?.score).toBe(0);
    });

    test('does not score null responses as NUMERIC_MATCH zero', () => {
      const source = CodingFactory.createCodingVariable('v1');
      source.sourceParameters = {
        processing: ['TAKE_EMPTY_AS_VALID']
      };
      source.codes = <CodeData[]>[
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: true,
              rules: [{ method: 'NUMERIC_MATCH', parameters: ['0'] }]
            }
          ]
        },
        {
          id: 0,
          score: 0,
          label: '',
          type: 'RESIDUAL_AUTO',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: []
        }
      ];

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: null, status: 'VALUE_CHANGED' } as Response],
        [source]
      );

      const response = coded.find(r => r.id === 'v1');
      expect(response?.status).toBe('CODING_COMPLETE');
      expect(response?.code).toBe(0);
      expect(response?.score).toBe(0);
    });

    test('codes an explicit SOLVER null with IS_NULL', () => {
      const source = CodingFactory.createCodingVariable('v1');
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1')} > 0 ? 1 : null`,
          processing: []
        },
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: true,
                rules: [{ method: 'IS_NULL', parameters: [] }]
              }
            ]
          },
          {
            id: 0,
            score: 0,
            label: '',
            type: 'RESIDUAL_AUTO',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: []
          }
        ]
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 0, status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );
      const response = coded.find(r => r.id === 'd1');

      expect(response?.status).toBe('CODING_COMPLETE');
      expect(response?.value).toBeNull();
      expect(response?.code).toBe(1);
      expect(response?.score).toBe(1);
    });

    test('uses RESIDUAL_AUTO for SOLVER null instead of IS_EMPTY or numeric rules', () => {
      const source = CodingFactory.createCodingVariable('v1');
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1')} > 0 ? 1 : null`,
          processing: []
        },
        codes: <CodeData[]>[
          {
            id: 1,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: true,
                rules: [{ method: 'IS_EMPTY', parameters: [] }]
              }
            ]
          },
          {
            id: 2,
            score: 1,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: true,
                rules: [{ method: 'NUMERIC_MATCH', parameters: ['0'] }]
              }
            ]
          },
          {
            id: 0,
            score: 0,
            label: '',
            type: 'RESIDUAL_AUTO',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: []
          }
        ]
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 0, status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );
      const response = coded.find(r => r.id === 'd1');

      expect(response?.status).toBe('CODING_COMPLETE');
      expect(response?.value).toBeNull();
      expect(response?.code).toBe(0);
      expect(response?.score).toBe(0);
    });

    test('applies an empty policy when a downstream SOLVER consumes a coded null', () => {
      const source = CodingFactory.createCodingVariable('v1');
      const nullDerived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1')} > 0 ? 1 : null`,
          processing: []
        },
        codes: <CodeData[]>[
          {
            id: 1,
            score: 0,
            label: '',
            type: 'FULL_CREDIT',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: [
              {
                ruleOperatorAnd: true,
                rules: [{ method: 'IS_NULL', parameters: [] }]
              }
            ]
          }
        ]
      } as VariableCodingData;

      const downstream: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d2'),
        sourceType: 'SOLVER',
        deriveSources: ['d1'],
        sourceParameters: {
          solverExpression: `${solverRef('d1:4')} + 1`,
          processing: []
        },
        codes: <CodeData[]>[
          {
            id: 0,
            score: 0,
            label: '',
            type: 'RESIDUAL_AUTO',
            manualInstruction: '',
            ruleSetOperatorAnd: false,
            ruleSets: []
          }
        ]
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 0, status: 'VALUE_CHANGED' } as Response],
        [source, nullDerived, downstream]
      );
      const sourceResponse = coded.find(r => r.id === 'd1');
      const downstreamResponse = coded.find(r => r.id === 'd2');

      expect(sourceResponse?.status).toBe('CODING_COMPLETE');
      expect(sourceResponse?.value).toBeNull();
      expect(downstreamResponse?.status).toBe('CODING_COMPLETE');
      expect(downstreamResponse?.value).toBe(5);
      expect(downstreamResponse?.code).toBe(0);
    });

    test('marks empty string as INVALID for BASE unless TAKE_EMPTY_AS_VALID is set', () => {
      const v1 = CodingFactory.createCodingVariable('v1');
      v1.sourceParameters = v1.sourceParameters || { processing: [] };
      v1.sourceParameters.processing = [];

      const responses: Response[] = [
        { id: 'v1', value: '', status: 'VALUE_CHANGED' } as Response
      ];

      const coded = CodingSchemeFactory.code(responses, [v1]);
      expect(coded.find(r => r.id === 'v1')?.status).toBe('INVALID');

      const v1ok = CodingFactory.createCodingVariable('v1');
      v1ok.sourceParameters = v1ok.sourceParameters || { processing: [] };
      v1ok.sourceParameters.processing = [
        'TAKE_EMPTY_AS_VALID' as SourceProcessingType
      ];
      const codedOk = CodingSchemeFactory.code(responses, [v1ok]);
      expect(codedOk.find(r => r.id === 'v1')?.status).toBe('VALUE_CHANGED');
    });

    test('sets DERIVE_ERROR for SOLVER empty source without explicit policy', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: '', status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBeNull();
      expect(derivedResponse?.status).toBe('DERIVE_ERROR');
    });

    test('applies SOLVER empty-value default without TAKE_EMPTY_AS_VALID source normalization', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:0')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: '', status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBe(1);
      expect(derivedResponse?.status).toBe('NO_CODING');
    });

    test('applies SOLVER non-numeric default from second policy position without source normalization', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:ERROR:5')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 'abc', status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBe(6);
      expect(derivedResponse?.status).toBe('NO_CODING');
    });

    test('sets derived response to CODING_INCOMPLETE for SOLVER INC policy without source normalization', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:ERROR:INC')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 'abc', status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBeNull();
      expect(derivedResponse?.status).toBe('CODING_INCOMPLETE');
    });

    test('does not apply SOLVER default to genuinely INVALID source coding result', () => {
      const source = CodingFactory.createCodingVariable('v1');
      source.codes = <CodeData[]>[
        {
          id: 'INVALID',
          score: 0,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH', parameters: ['abc'] }]
            }
          ]
        }
      ];

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:ERROR:5')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 'abc', status: 'VALUE_CHANGED' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBeNull();
      expect(derivedResponse?.status).toBe('INVALID');
    });

    test('applies SOLVER empty-value default to incoming empty INVALID base response', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:0')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: '', status: 'INVALID' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBe(1);
      expect(derivedResponse?.status).toBe('NO_CODING');
    });

    test('applies SOLVER empty-value default to incoming null INVALID base response', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:0')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: null, status: 'INVALID' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBe(1);
      expect(derivedResponse?.status).toBe('NO_CODING');
    });

    test('applies SOLVER empty-value default to incoming whitespace INVALID base response', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:0')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: '   ', status: 'INVALID' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBe(1);
      expect(derivedResponse?.status).toBe('NO_CODING');
    });

    test('does not apply SOLVER non-numeric default to incoming non-empty INVALID base response', () => {
      const source = CodingFactory.createCodingVariable('v1');

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'SOLVER',
        deriveSources: ['v1'],
        sourceParameters: {
          solverExpression: `${solverRef('v1:ERROR:5')} + 1`,
          processing: []
        },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'v1', value: 'abc', status: 'INVALID' } as Response],
        [source, derived]
      );

      const derivedResponse = coded.find(r => r.id === 'd1');
      expect(derivedResponse?.value).toBeNull();
      expect(derivedResponse?.status).toBe('INVALID');
    });

    test('maps response ids from alias to id and back to alias', () => {
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('ID_1'),
        alias: 'ALIAS_1',
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'ALIAS_1', value: 1, status: 'VALUE_CHANGED' } as Response],
        [coding]
      );

      expect(coded[0].id).toBe('ALIAS_1');
    });

    test('prefers public aliases while derived sources keep using technical ids', () => {
      const alias02: VariableCodingData = {
        ...CodingFactory.createCodingVariable('04'),
        alias: '02',
        codes: []
      } as VariableCodingData;
      const technical02: VariableCodingData = {
        ...CodingFactory.createCodingVariable('02'),
        alias: '05',
        codes: [{
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [{
            ruleOperatorAnd: false,
            rules: [{ method: 'MATCH', parameters: ['technical-02'] }]
          }]
        }]
      } as VariableCodingData;
      const copiedTechnical02: VariableCodingData = {
        ...CodingFactory.createCodingVariable('copy_02'),
        alias: 'COPY_02',
        sourceType: 'COPY_VALUE',
        deriveSources: ['02'],
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [
          { id: '02', value: 'public-02', status: 'VALUE_CHANGED' } as Response,
          { id: '05', value: 'technical-02', status: 'VALUE_CHANGED' } as Response
        ],
        [alias02, technical02, copiedTechnical02]
      );

      expect(coded.find(r => r.id === '02')?.value).toBe('public-02');
      expect(coded.find(r => r.id === '05')?.value).toBe('technical-02');
      expect(coded.find(r => r.id === 'COPY_02')?.value).toBe('technical-02');
    });

    test('codes derived alias shadowing as a single external variable', () => {
      const base = CodingFactory.createCodingVariable('01');
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d_1756129659039'),
        alias: '01',
        sourceType: 'COPY_VALUE',
        deriveSources: ['01'],
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: '01', value: 7, status: 'CODING_COMPLETE' } as Response],
        [base, derived]
      );

      expect(coded.filter(r => r.id === '01')).toHaveLength(1);
      expect(coded[0]).toEqual(
        expect.objectContaining({
          id: '01',
          value: 7,
          status: 'NO_CODING'
        })
      );
    });

    test('codes derived alias shadowing when the base variable has no alias', () => {
      const base = CodingFactory.createCodingVariable('01');
      delete base.alias;
      base.codes = [
        {
          id: 1,
          score: 1,
          label: '',
          type: 'FULL_CREDIT',
          manualInstruction: '',
          ruleSetOperatorAnd: false,
          ruleSets: [
            {
              ruleOperatorAnd: false,
              rules: [{ method: 'MATCH', parameters: ['7'] }]
            }
          ]
        }
      ] as CodeData[];
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d_1756129659039'),
        alias: '01',
        sourceType: 'COPY_VALUE',
        deriveSources: ['01'],
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: '01', value: '7', status: 'VALUE_CHANGED' } as Response],
        [base, derived]
      );

      expect(coded).toHaveLength(1);
      expect(coded[0]).toEqual(
        expect.objectContaining({
          id: '01',
          value: '7',
          status: 'NO_CODING'
        })
      );
    });

    test('codes derived alias shadowing separately per subform', () => {
      const base = CodingFactory.createCodingVariable('01');
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d_1756129659039'),
        alias: '01',
        sourceType: 'COPY_VALUE',
        deriveSources: ['01'],
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [
          {
            id: '01',
            value: 7,
            status: 'CODING_COMPLETE',
            subform: 'S1'
          } as Response,
          {
            id: '01',
            value: 9,
            status: 'CODING_COMPLETE',
            subform: 'S2'
          } as Response
        ],
        [base, derived]
      );

      expect(coded).toHaveLength(2);
      expect(coded.filter(r => r.id === '01' && r.subform === 'S1')).toHaveLength(1);
      expect(coded.filter(r => r.id === '01' && r.subform === 'S2')).toHaveLength(1);
      expect(coded).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: '01',
            value: 7,
            status: 'NO_CODING',
            subform: 'S1'
          }),
          expect.objectContaining({
            id: '01',
            value: 9,
            status: 'NO_CODING',
            subform: 'S2'
          })
        ])
      );
    });

    test('keeps subforms separated when mapping ids and returning results', () => {
      const coding: VariableCodingData = {
        ...CodingFactory.createCodingVariable('ID_1'),
        alias: 'ALIAS_1',
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [
          {
            id: 'ALIAS_1',
            value: 1,
            status: 'VALUE_CHANGED',
            subform: 'S1'
          } as Response,
          {
            id: 'ALIAS_1',
            value: 2,
            status: 'VALUE_CHANGED',
            subform: 'S2'
          } as Response
        ],
        [coding]
      );

      expect(coded).toHaveLength(2);
      expect(coded.every(r => r.id === 'ALIAS_1')).toBe(true);
      expect(new Set(coded.map(r => r.subform))).toEqual(
        new Set(['S1', 'S2'])
      );
    });

    test('removes a base response when a derived variable with the same id exists and base is unset-like', () => {
      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('v1'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['base1'],
        codes: []
      } as VariableCodingData;

      const base: VariableCodingData = {
        ...CodingFactory.createCodingVariable('v1'),
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const base1 = CodingFactory.createCodingVariable('base1');
      base1.sourceType = 'BASE';
      base1.sourceParameters = { processing: [] };

      const coded = CodingSchemeFactory.code(
        [
          // base response for v1 is effectively unset-like (no code/score and not coded)
          { id: 'v1', value: null, status: 'UNSET' } as Response,
          // source for derived v1
          { id: 'base1', value: 7, status: 'VALUE_CHANGED' } as Response
        ],
        [base1, base, derived]
      );

      // should keep only one v1 response (the derived placeholder/response, not the original base one)
      const v1Responses = coded.filter(r => r.id === 'v1');
      expect(v1Responses).toHaveLength(1);
    });

    test('handles derivation errors by calling onError and setting DERIVE_ERROR', () => {
      const base1: VariableCodingData = {
        ...CodingFactory.createCodingVariable('base1'),
        sourceType: 'BASE',
        sourceParameters: { processing: ['TAKE_EMPTY_AS_VALID'] },
        codes: []
      } as VariableCodingData;

      const derived: VariableCodingData = {
        ...CodingFactory.createCodingVariable('d1'),
        sourceType: 'COPY_VALUE',
        deriveSources: ['base1'],
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const circularValue: unknown = {};
      (circularValue as { self?: unknown }).self = circularValue;

      const onError = jest.fn();
      const coded = CodingSchemeFactory.code(
        [
          {
            id: 'base1',
            value: circularValue as never,
            status: 'VALUE_CHANGED'
          } as Response,
          {
            id: 'd1', status: 'CODING_INCOMPLETE', value: 'old', code: 9, score: 4
          }
        ],
        [base1, derived],
        { onError }
      );

      expect(coded.find(r => r.id === 'd1')).toEqual({ id: 'd1', status: 'DERIVE_ERROR', value: null });
      expect(onError).toHaveBeenCalled();
    });

    test('skips dependency evaluation when a dependency has no response (BASE_NO_VALUE)', () => {
      const baseNoValue: VariableCodingData = {
        ...CodingFactory.createCodingVariable('nv1'),
        sourceType: 'BASE_NO_VALUE',
        codes: []
      } as VariableCodingData;

      const base: VariableCodingData = {
        ...CodingFactory.createCodingVariable('b1'),
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      const coded = CodingSchemeFactory.code(
        [{ id: 'b1', value: 1, status: 'VALUE_CHANGED' } as Response],
        [baseNoValue, base]
      );

      expect(coded.some(r => r.id === 'b1')).toBe(true);
    });

    test('skips a dependency node when it has no response', () => {
      const responses: Response[] = [
        { id: 'b1', value: 1, status: 'VALUE_CHANGED' } as Response
      ];

      const base: VariableCodingData = {
        ...CodingFactory.createCodingVariable('b1'),
        sourceType: 'BASE',
        sourceParameters: { processing: [] },
        codes: []
      } as VariableCodingData;

      // Create a dependency node for an id that has no response/coding.
      const deps = [
        {
          id: 'missing',
          level: 0,
          sources: [],
          page: ''
        }
      ];

      // Exercise dependency execution defensively when a node has no matching response/coding.
      expect(() => executeDependencyPlan(
        responses,
        [base],
        { varDependencies: deps, globalDeriveError: false },
        applyDerivationsAndCoding,
        {}
      )
      ).not.toThrow();
    });
  });
});
