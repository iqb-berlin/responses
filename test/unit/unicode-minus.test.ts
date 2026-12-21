import { CodingFactory, CodingSchemeFactory } from '../../src';
import { getValueAsNumber } from '../../src/value-transform';

describe('negative numeric answers', () => {
  const evaluate = (value: string) => {
    const source = CodingFactory.createCodingVariable('v');
    source.codes = [
      { id: 2, ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters: ['-1'] }] }] },
      { id: 0, type: 'RESIDUAL_AUTO', score: 0 }
    ];
    const solver = CodingFactory.createCodingVariable('d');
    solver.sourceType = 'SOLVER';
    solver.deriveSources = [source.id];
    solver.sourceParameters = { solverExpression: `\${${source.id}:0:INC} + 1`, processing: [] };
    solver.codes = [{ id: 3, score: 1, ruleSets: [{ rules: [{ method: 'NUMERIC_MATCH', parameters: ['0'] }] }] }];
    return CodingSchemeFactory.code([{ id: 'v', status: 'VALUE_CHANGED', value }], [source, solver]);
  };

  test.each(['-', '–', '−'])('interprets a leading %s only in numeric contexts', sign => {
    const value = `${sign}1`;
    expect(getValueAsNumber(value)).toBe(-1);
    expect(getValueAsNumber(`${sign}3,14`)).toBe(-3.14);
    const text = CodingFactory.createCodingVariable('v');
    text.codes = [{ id: 1, ruleSets: [{ rules: [{ method: 'MATCH', parameters: ['-1'] }] }] }];
    const textResult = CodingFactory.code({ id: 'v', status: 'VALUE_CHANGED', value }, text);
    expect(textResult.code).toBe(sign === '-' ? 1 : undefined);
    const results = evaluate(value);
    expect(results.find(r => r.id === 'v')).toMatchObject({ value, code: 2 });
    expect(results.find(r => r.id === 'd')).toMatchObject({ value: 0, code: 3, score: 1 });
  });

  test.each(['-', '–', '−', '1–2', '3−1', '−1x', '–abc'])('rejects %s and applies the INC policy', value => {
    expect(getValueAsNumber(value)).toBeNull();
    expect(evaluate(value).find(r => r.id === 'd')?.status).toBe('CODING_INCOMPLETE');
  });
});
