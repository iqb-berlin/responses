import {
  CodingRule, CodingScheme, RuleSet, VariableCodingData
} from '@iqbspecs/coding-scheme';
import { CodingFactory, CodingSchemeFactory } from '../../src';
import { isMatchRuleSet } from '../../src/rule-engine';

describe('array references and rule operators', () => {
  function expectBlockedScore(coding: VariableCodingData, value: string | string[]) {
    const second = CodingFactory.createCodingVariable('q');
    second.codes = [{ id: 1, score: 1, ruleSets: [{ rules: [{ method: 'MATCH', parameters: ['B'] }] }] }];
    const derived: VariableCodingData = {
      ...CodingFactory.createCodingVariable('d'),
      sourceType: 'CONCAT_CODE',
      deriveSources: ['v', 'q'],
      codes: [{ id: 9, score: 4, ruleSets: [{ rules: [{ method: 'MATCH', parameters: ['0_1'] }] }] }]
    };
    const result = CodingSchemeFactory.code([
      { id: 'v', status: 'VALUE_CHANGED', value }, { id: 'q', status: 'VALUE_CHANGED', value: 'B' }
    ], [coding, second, derived]);
    ['v', 'd'].forEach(id => {
      const blocked = result.find(r => r.id === id);
      expect(blocked?.status).toBe('CODING_ERROR');
      expect(blocked?.code).toBeUndefined();
      expect(blocked?.score).toBeUndefined();
    });
    expect(result.find(r => r.id === 'v')?.value).toEqual(value);
  }

  test.each([1, 0.5, -2, 'ANY'])('rejects invalid fragment %s before scoring a fallback or a derived code', index => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = 'cm (\\d+)';
    coding.codes = [{
      id: 1,
      score: 1,
      ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters: ['5'], fragment: index as number }] }]
    }, { id: 0, type: 'RESIDUAL_AUTO', score: 0 }];
    expect(CodingSchemeFactory.validate([{ id: 'v', type: 'STRING' }], [coding])).toContainEqual(
      expect.objectContaining({ type: 'RULE_PARAMETER_INVALID', breaking: true })
    );
    expectBlockedScore(coding, 'cm 5');
  });

  test.each<CodingRule>([
    { method: 'NUMERIC_MIN', parameters: ['3'], fragment: 0 },
    { method: 'NUMERIC_MATCH', parameters: ['5'], fragment: 0 },
    { method: 'MATCH', parameters: ['cm'], fragment: 1 },
    { method: 'MATCH_REGEX', parameters: ['.*'], fragment: 1 }
  ])('a missing capture fails $method and allows a fallback', rule => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '(\\d+)\\s*(cm|mm)';
    coding.codes = [{ id: 1, score: 1, ruleSets: [{ rules: [rule] }] }];
    const code = (value: string) => CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding);
    expect(code('5 cm').code).toBe(1);
    expect(code('fünf Zentimeter').status).toBe('CODING_INCOMPLETE');
    coding.codes.push({ id: 0, type: 'RESIDUAL_AUTO', score: 0 });
    expect(code('fünf Zentimeter')).toMatchObject({ status: 'CODING_COMPLETE', code: 0, score: 0 });
  });

  test.each([0, 1])('an unmatched member at position %i allows the fallback', position => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^(\\d+) cm$';
    const set: RuleSet = {
      valueArrayPos: position,
      rules: [{ method: 'NUMERIC_MATCH', parameters: ['5'], fragment: 0 }]
    };
    coding.codes = [{ id: 1, score: 1, ruleSets: [set] }, { id: 0, type: 'RESIDUAL_AUTO', score: 0 }];
    ['x', '7 cm', '5 cm'].forEach(other => {
      const value = position === 0 ? ['x', other] : [other, 'x'];
      expect(CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding).code).toBe(0);
    });
    set.valueArrayPos = 'ANY_OPEN';
    expect(CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value: ['x', '5 cm'] }, coding).code).toBe(1);
  });

  test.each([
    ['LENGTH', '2'], ['SUM', '0']
  ] as const)('%s uses the aggregate even when no member matches the pattern', (valueArrayPos, expected) => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^(\\d+) cm$';
    const rule: CodingRule = { method: 'NUMERIC_MATCH', parameters: [expected], fragment: 0 };
    coding.codes = [
      { id: 1, score: 1, ruleSets: [{ valueArrayPos, rules: [rule] }] },
      { id: 0, score: 0, type: 'RESIDUAL_AUTO' }
    ];
    const code = () => CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value: ['x', 'y'] }, coding);
    expect(code()).toMatchObject({ status: 'CODING_COMPLETE', code: 1, score: 1 });
    rule.parameters = ['99'];
    expect(code()).toMatchObject({ status: 'CODING_COMPLETE', code: 0, score: 0 });
  });

  test.each<[string[], string, number]>([
    [['5x', 'x'], '5', 1],
    [['x', '5x'], '5', 1],
    [['2x', '3x'], '5', 1],
    [['x', 'x'], '5', 0],
    [['x', 'x'], '0', 1]
  ])('SUM skips unmatched optional captures in %j when comparing with %s', (value, threshold, expected) => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^(\\d+)?x$';
    const rule: CodingRule = { method: 'NUMERIC_MATCH', parameters: [threshold], fragment: 0 };
    coding.codes = [
      { id: 1, score: 1, ruleSets: [{ valueArrayPos: 'SUM', rules: [rule] }] },
      { id: 0, score: 0, type: 'RESIDUAL_AUTO' }
    ];
    const result = CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding);
    expect(result).toMatchObject({ status: 'CODING_COMPLETE', code: expected, score: expected });
  });

  test('SUM still rejects a fragment index outside the pattern', () => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^(\\d+)?x$';
    coding.codes = [{
      id: 1,
      score: 1,
      ruleSets: [{
        valueArrayPos: 'SUM', rules: [{ method: 'NUMERIC_MATCH', parameters: ['5'], fragment: 1 }]
      }]
    }, { id: 0, score: 0, type: 'RESIDUAL_AUTO' }];
    expectBlockedScore(coding, ['5x', 'x']);
  });

  test('distinguishes an optional capture from an invalid group in text and lists', () => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^(?:cm)(?:\\((?<amount>\\d+)\\))?$';
    coding.codes = [{
      id: 1, ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters: ['5'], fragment: 0 }] }]
    }, { id: 0, type: 'RESIDUAL_AUTO', score: 0 }];
    const code = (value: string | string[]) => CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding);
    expect([code('cm'), code(['cm']), code('cm(5)'), code(['cm(5)'])].map(r => r.code)).toEqual([0, 0, 1, 1]);
    expect(code('five centimeters').code).toBe(0);
    expect(code(['five centimeters']).code).toBe(0);
    expect(code(['five centimeters', 'cm(5)']).code).toBe(1);
    coding.codes[0].ruleSets![0].valueArrayPos = 1;
    expect(code(['bad', 'cm']).code).toBe(0);
    delete coding.codes[0].ruleSets![0].valueArrayPos;
    coding.fragmenting = '^(?:cm)\\(\\d+\\)$';
    expect(code(['cm(5)']).status).toBe('CODING_ERROR');
  });

  const alternatives: CodingRule[] = [
    { method: 'MATCH', parameters: ['A'] },
    { method: 'MATCH', parameters: ['B'] }
  ];

  test.each<[string | string[], number]>([
    ['ABC-123', 0],
    [['ABC-123', 'bad'], 0],
    [['bad', 'ABC-123'], 1],
    [['ABC-123'], 0],
    [['ABC-123', 'ABC-999'], 0],
    [['ABC-999', 'ABC-123'], 1]
  ])('requires the second position for fragmented answer %j', (value, expected) => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '([A-Za-z]+)-(\\d+)';
    coding.codes = [{
      id: 1,
      score: 1,
      ruleSets: [{
        valueArrayPos: 1,
        rules: [{ method: 'NUMERIC_MATCH', parameters: ['123'], fragment: 1 }]
      }]
    }, {
      id: 0, score: 0, type: 'RESIDUAL_AUTO', ruleSets: []
    }];
    const result = CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding);
    expect(result.status).toBe('CODING_COMPLETE');
    expect(result.code).toBe(expected);
    expect(result.score).toBe(expected);
  });

  test('only position zero can address a scalar, including null and fragmented text', () => {
    const rules: CodingRule[] = [{ method: 'IS_NULL' }];
    expect(isMatchRuleSet(null, { rules, valueArrayPos: 1 }, false, [])).toBe(false);
    expect(isMatchRuleSet([0, null], { rules, valueArrayPos: 1 }, true, [])).toBe(true);
    expect(isMatchRuleSet('A', { rules: alternatives, valueArrayPos: 99 }, false, [])).toBe(false);
    expect(isMatchRuleSet(['A'], { rules: alternatives, valueArrayPos: 0 }, false, [])).toBe(true);
  });

  test.each<[string[], string]>([
    [['A'], 'CODING_COMPLETE'],
    [['A', 'A'], 'CODING_COMPLETE'],
    [['A', 'B'], 'CODING_INCOMPLETE']
  ])('legacy -1 matches the loader on direct calls for %j without mutating the scheme', (value, status) => {
    const set = { rules: [alternatives[0]], valueArrayPos: -1 };
    const coding = CodingFactory.createCodingVariable('v');
    coding.codes = [{ id: 1, ruleSets: [set] }];
    const loaded = new CodingScheme({ version: '3.3', variableCodings: [structuredClone(coding)] });
    const response = { id: 'v', status: 'VALUE_CHANGED' as const, value };
    const result = CodingFactory.code(response, coding);
    expect(result.status).toBe(status);
    expect(result).toEqual(CodingFactory.code(response, loaded.variableCodings[0]));
    expect(set.valueArrayPos).toBe(-1);
  });

  test.each([0.5, NaN, Infinity])('rejects invalid index %s even without position labels', valueArrayPos => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.codes = [{ id: 1, ruleSets: [{ rules: alternatives, valueArrayPos }] }];
    expect(CodingSchemeFactory.validate([{ id: 'v', type: 'string', multiple: true }], [coding]))
      .toContainEqual(expect.objectContaining({ type: 'RULESET_VALUE_ARRAY_POS_INVALID', breaking: true }));
  });

  test.each([undefined, 0])('a missing capture is distinct from literal undefined (position %s)', valueArrayPos => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^(A)(?:-(.*))?$';
    coding.codes = [{
      id: 1,
      ruleSets: [{ valueArrayPos, rules: [{ method: 'MATCH_REGEX', parameters: ['^undefined$'], fragment: 1 }] }]
    }, { id: 0, type: 'RESIDUAL_AUTO', ruleSets: [] }];
    const code = (value: string[]) => CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding);
    expect(code(['A']).code).toBe(0);
    expect(code(['A-undefined']).code).toBe(1);
  });

  test('a scalar point outside the pattern can receive a residual score', () => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.fragmenting = '^A = \\((\\d+), (\\d+)\\)$';
    coding.codes = [{
      id: 1, ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters: ['1'], fragment: 0 }] }]
    }, { id: 0, type: 'RESIDUAL_AUTO', score: 0 }];
    const code = (value: string) => CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, coding);
    expect(code('A = {}')).toMatchObject({
      status: 'CODING_COMPLETE', value: 'A = {}', code: 0, score: 0
    });
    expect(code('A = (9, 2)')).toMatchObject({ status: 'CODING_COMPLETE', code: 0, score: 0 });
  });

  test('the pipeline drops stale results only for changed answers, even when coding is skipped', () => {
    const coding = CodingFactory.createCodingVariable('v');
    const old = {
      id: 'v', code: 9, score: 3, value: ['A'], status: 'CODING_COMPLETE' as const
    };
    const changed = { ...old, status: 'VALUE_CHANGED' as const };
    expect(CodingSchemeFactory.code([old], [coding])).toEqual([old]);
    expect(CodingSchemeFactory.code([changed], [coding])).toEqual([{ id: 'v', status: 'NO_CODING', value: ['A'] }]);
    expect(CodingSchemeFactory.code([{ ...changed, value: [] }], [coding]))
      .toEqual([{ id: 'v', status: 'INVALID', value: [] }]);
    expect(changed.score).toBe(3);
  });

  test('recoding never retains previous points on a missing position or coding error', () => {
    const coding = CodingFactory.createCodingVariable('v');
    coding.codes = [{ id: 1, score: 1, ruleSets: [{ valueArrayPos: 1, rules: alternatives }] }];
    const response = {
      id: 'v', status: 'VALUE_CHANGED' as const, value: ['A'], code: 1, score: 1
    };
    const { id, value } = response;
    expect(CodingFactory.code(response, coding)).toEqual({ id, value, status: 'CODING_INCOMPLETE' });
    const [incomplete] = CodingSchemeFactory.code([response], [coding]);
    expect(incomplete.status).toBe('CODING_INCOMPLETE');
    expect(incomplete.code).toBeUndefined();
    expect(incomplete.score).toBeUndefined();
    coding.codes.push({
      id: 7, score: 0, type: 'RESIDUAL_AUTO', ruleSets: []
    });
    expect(CodingFactory.code(response, coding)).toMatchObject({ status: 'CODING_COMPLETE', code: 7, score: 0 });
    coding.fragmenting = '(';
    expect(CodingFactory.code(response, coding)).toEqual({ id, value, status: 'CODING_ERROR' });
    expect(response).toMatchObject({ status: 'VALUE_CHANGED', code: 1, score: 1 });
  });

  test('distinguishes a missing position from a present null and an omitted position', () => {
    const rules: CodingRule[] = [{ method: 'IS_NULL' }];
    expect(isMatchRuleSet([null], { rules, valueArrayPos: 0 }, true, [])).toBe(true);
    expect(isMatchRuleSet([null], { rules, valueArrayPos: 1 }, true, [])).toBe(false);
    expect(isMatchRuleSet([null], { rules }, true, [])).toBe(true);
    expect(isMatchRuleSet(null, { rules, valueArrayPos: 0 }, false, [])).toBe(true);
    expect(isMatchRuleSet([], { rules: [{ method: 'IS_EMPTY' }], valueArrayPos: 0 }, true, [])).toBe(false);
  });

  test.each<['ANY' | 'ANY_OPEN', string[], boolean]>([
    ['ANY', ['A', 'B'], true],
    ['ANY', ['A', 'C'], false],
    ['ANY', ['B'], true],
    ['ANY', [], false],
    ['ANY_OPEN', ['A', 'C'], true],
    ['ANY_OPEN', ['C', 'B'], true],
    ['ANY_OPEN', ['B'], true],
    ['ANY_OPEN', ['C'], false],
    ['ANY_OPEN', [], false]
  ])('%s applies OR to each member of %j', (valueArrayPos, values, expected) => {
    expect(isMatchRuleSet(values, {
      valueArrayPos, ruleOperatorAnd: false, rules: alternatives
    }, true, [])).toBe(expected);
  });

  test.each(['ANY', 'ANY_OPEN'] as const)('%s keeps AND rules on the same member', valueArrayPos => {
    expect(isMatchRuleSet(['A', 'B'], {
      valueArrayPos, ruleOperatorAnd: true, rules: alternatives
    }, true, [])).toBe(false);
    expect(isMatchRuleSet(['A', 'A'], {
      valueArrayPos,
      ruleOperatorAnd: true,
      rules: [alternatives[0], { method: 'MATCH_REGEX', parameters: ['^A$'] }]
    }, true, [])).toBe(true);
  });

  test.each([false, true])('omitted references preserve legacy rule-wise matching (AND=%s)', ruleOperatorAnd => {
    const ruleSet: RuleSet = { ruleOperatorAnd, rules: alternatives };
    const restored: RuleSet = JSON.parse(JSON.stringify(ruleSet));
    expect(isMatchRuleSet(['A', 'B'], restored, true, [])).toBe(true);
    expect(restored).not.toHaveProperty('valueArrayPos');
    expect(isMatchRuleSet(['A', 'C'], restored, true, [])).toBe(!ruleOperatorAnd);
  });

  test.each([undefined, 'ANY', 'ANY_OPEN'] as const)('%s preserves IS_EMPTY on an empty array', valueArrayPos => {
    expect(isMatchRuleSet([], {
      ...(valueArrayPos ? { valueArrayPos } : {}),
      ruleOperatorAnd: false,
      rules: [{ method: 'IS_EMPTY' }]
    }, true, [])).toBe(true);
  });

  describe('fragmented marking responses from coding-components issue 276', () => {
    const rules: CodingRule[] = [
      { method: 'NUMERIC_MORE_THAN', parameters: ['74'], fragment: 0 },
      { method: 'NUMERIC_LESS_THAN', parameters: ['74'], fragment: 1 }
    ];
    const before = ['63-64-#f9f871', '66-67-#f9f871', '69-70-#f9f871', '72-73-#f9f871'];
    const after = ['75-76-#f9f871', '78-79-#f9f871', '81-81-#f9f871'];
    const mixed = [...before, ...after];
    const coding = (ruleSets: RuleSet[], ruleSetOperatorAnd = false): VariableCodingData => ({
      ...CodingFactory.createCodingVariable('marking'),
      fragmenting: '^(\\d+)-(\\d+)-#',
      codes: [{
        id: 41, type: 'NO_CREDIT', score: 0, ruleSetOperatorAnd, ruleSets
      }]
    });
    const code = (value: string[], scheme: VariableCodingData) => CodingFactory.code(
      { id: 'marking', status: 'VALUE_CHANGED', value }, JSON.parse(JSON.stringify(scheme))
    );

    test.each([[before], [after], [mixed]])('ANY with OR accepts only-outside selections %j', value => {
      const result = code(value, coding([{ valueArrayPos: 'ANY', ruleOperatorAnd: false, rules }]));
      expect(result.status).toBe('CODING_COMPLETE');
      expect(result.code).toBe(41);
      expect(result.score).toBe(0);
    });

    test('ANY rejects an additional target match while ANY_OPEN accepts the outside members', () => {
      const value = [...mixed, '74-74-#f9f871'];
      const ruleSet: RuleSet = { valueArrayPos: 'ANY', ruleOperatorAnd: false, rules };
      expect(code(value, coding([ruleSet])).status).toBe('CODING_INCOMPLETE');
      expect(code(value, coding([{ ...ruleSet, valueArrayPos: 'ANY_OPEN' }])).code).toBe(41);
    });

    test('two strict sets differ from one strict set containing OR alternatives', () => {
      const separate = coding(rules.map(rule => ({ valueArrayPos: 'ANY', rules: [rule] })));
      expect(code(before, separate).code).toBe(41);
      expect(code(after, separate).code).toBe(41);
      expect(code(mixed, separate).status).toBe('CODING_INCOMPLETE');
    });

    test('the original omitted references still match mixed selections after a JSON round trip', () => {
      const original = coding(rules.map(rule => ({ rules: [rule] })));
      const serialized = JSON.stringify(original);
      expect(code(mixed, original).code).toBe(41);
      expect(JSON.stringify(original)).toBe(serialized);
      expect(original.codes?.[0].ruleSets?.every(set => !('valueArrayPos' in set))).toBe(true);
    });
  });
});
