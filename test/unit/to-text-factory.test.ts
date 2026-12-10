import {
  CodeData,
  CodeType,
  ProcessingParameterType,
  RuleMethod,
  SourceProcessingType,
  SourceType,
  VariableSourceParameters
} from '@iqbspecs/coding-scheme';
import { VariableInfo } from '@iqbspecs/variable-info/variable-info.interface';
import { CodingSchemeTextFactory, ToTextFactory } from '../../src';

describe('ToTextFactory', () => {
  describe('sourceAsText', () => {
    test('BASE includes processing annotations', () => {
      const parameters: VariableSourceParameters = {
        processing: ['TAKE_EMPTY_AS_VALID', 'TAKE_DISPLAYED_AS_VALUE_CHANGED']
      } as unknown as VariableSourceParameters;
      const text = ToTextFactory.sourceAsText(
        'var1',
        'BASE' as SourceType,
        [],
        parameters
      );
      expect(text).toContain("Basisvariable 'var1'");
      expect(text).toContain('leerer Wert ist gültig');
      expect(text).toContain('angezeigt gilt als geändert');
    });

    test('MANUAL names only the notes that act on it', () => {
      const parameters = {
        processing: ['TAKE_EMPTY_AS_VALID', 'TAKE_NOT_REACHED_AS_VALUE_CHANGED']
      } as unknown as VariableSourceParameters;
      expect(ToTextFactory.sourceAsText('m', 'MANUAL', ['a', 'b'], parameters))
        .toBe("Manuelle Kodierung von Variablen 'a, b' (nicht erreicht gilt als geändert)");
    });

    test('COPY_VALUE without source returns fallback text', () => {
      const text = ToTextFactory.sourceAsText(
        'x',
        'COPY_VALUE' as SourceType,
        []
      );
      expect(text).toBe('Kopie, aber keine Quelle angegeben');
    });

    test('unknown source type returns fallback', () => {
      const text = ToTextFactory.sourceAsText(
        'x',
        '__UNKNOWN__' as unknown as SourceType,
        []
      );
      expect(text).toBe('Unbekannte Quelle');
    });
  });

  describe('processingAsText', () => {
    test('unknown processing value is reported', () => {
      const text = ToTextFactory.processingAsText([
        '__UNKNOWN__' as unknown as ProcessingParameterType
      ]);
      expect(text).toContain(
        "?? unbekannter Wert für Prozessparameter '__UNKNOWN__'"
      );
    });

    test('fragmenting appends fragmenting description', () => {
      const text = ToTextFactory.processingAsText([], '([0-9]+)');
      expect(text).toContain('Fragmentierung');
      expect(text).toContain("'([0-9]+)'");
    });
  });

  describe('varInfoAsText', () => {
    test.each(['number', 'NUMBER'])('spells the floating-point label correctly for %s', type => {
      const varInfo = {
        id: 'v1',
        type,
        multiple: false,
        nullable: false,
        values: [],
        valuePositionLabels: []
      } as unknown as VariableInfo;

      expect(ToTextFactory.varInfoAsText(varInfo)).toEqual(['Datentyp: Zahl (Fließkomma)']);
    });

    test('renders type/format/multiple/nullable and values', () => {
      const varInfo: VariableInfo = {
        id: 'v1',
        label: 'Var 1',
        type: 'string',
        format: 'latex',
        multiple: true,
        nullable: true,
        values: [
          { value: 'A', label: 'Alpha' },
          { value: 2, label: 'Two' },
          { value: true, label: 'Yes' }
        ],
        valuesComplete: true,
        valuePositionLabels: ['pos1', 'pos2'],
        page: 'P1'
      } as unknown as VariableInfo;

      const lines = ToTextFactory.varInfoAsText(varInfo);

      expect(lines[0]).toContain('Datentyp:');
      expect(lines[0]).toContain('String/Text');
      expect(lines[0]).toContain('Mathematische Formel im LaTeX-Format');
      expect(lines[0]).toContain('Liste/mehrfach');
      expect(lines[0]).toContain('"null"-Wert möglich');

      expect(lines.join('\n')).toContain('Mögliche Werte:');
      expect(lines.join('\n')).toContain('"A - Alpha"');
      expect(lines.join('\n')).toContain('"2 - Two"');
      expect(lines.join('\n')).toContain('"Ja/Wahr - Yes"');

      expect(lines.join('\n')).toContain(
        'Bezeichnungen der Werte-Positionen in der Liste'
      );
      expect(lines.join('\n')).toContain('geschlossenes Format');
      expect(lines.join('\n')).toContain('Variable ist auf Seite "P1"');
    });

    test.each([
      ['CHEM_ELEMENT_SYMBOLS', 'string', 'String/Text', 'Chemische Elementsymbole (durch Leerzeichen getrennt)'],
      ['CHEM_MOLECULE', 'json', 'Daten im JSON-Format', 'Molekül mit Bild (JSON)'],
      ['chem-element-symbols', 'string', 'String/Text', 'Chemische Elementsymbole (durch Leerzeichen getrennt)'],
      ['chem-molecule', 'json', 'Daten im JSON-Format', 'Molekül mit Bild (JSON)']
    ])('names the chemistry widget format %s', (format, type, typeText, formatText) => {
      const varInfo = {
        id: 'v1',
        type,
        format,
        multiple: false,
        nullable: false,
        values: [],
        valuePositionLabels: []
      } as unknown as VariableInfo;

      expect(ToTextFactory.varInfoAsText(varInfo)[0]).toBe(`Datentyp: ${typeText}; Format: ${formatText}`);
    });

    test.each([
      ['string', 'STRING', 'text-selection', 'TEXT_SELECTION'],
      ['integer', 'INTEGER', 'image', 'IMAGE'],
      ['number', 'NUMBER', 'capture-image', 'CAPTURE_IMAGE'],
      ['boolean', 'BOOLEAN', 'audio', 'AUDIO'],
      ['attachment', 'ATTACHMENT', 'ggb-file', 'GGB_FILE'],
      ['json', 'JSON', 'ggb-variable', 'GGB_VARIABLE'],
      ['no-value', 'NO_VALUE', 'non-negative', 'NON_NEGATIVE'],
      ['string', 'STRING', 'latex', 'LATEX'],
      ['string', 'STRING', 'math-ml', 'MATH_ML'],
      ['json', 'JSON', 'math-table', 'MATH_TABLE'],
      ['string', 'STRING', 'math-text-mix', 'MATH_TEXT_MIX']
    ])('names %s/%s with format %s/%s the same in both spellings', (typeV1, typeV2, formatV1, formatV2) => {
      const asText = (type: string, format: string) => ToTextFactory.varInfoAsText({
        id: 'v1',
        type,
        format,
        multiple: false,
        nullable: false,
        values: [],
        valuePositionLabels: []
      } as unknown as VariableInfo)[0];

      const v1Text = asText(typeV1, formatV1);
      expect(v1Text).not.toContain('unbekannt');
      expect(asText(typeV2, formatV2)).toBe(v1Text);
    });

    test('shows an unknown type and format as written', () => {
      const varInfo = {
        id: 'v1',
        type: 'Fancy-Type',
        format: 'fancy_format',
        multiple: false,
        nullable: false,
        values: [],
        valuePositionLabels: []
      } as unknown as VariableInfo;

      expect(ToTextFactory.varInfoAsText(varInfo)[0])
        .toBe('Datentyp: unbekannt "Fancy-Type"; Format: unbekannt "fancy_format"');
    });
  });

  describe('codeAsText', () => {
    test('uses type label mapping and uppercases in SIMPLE mode', () => {
      const code: CodeData = {
        id: 1,
        score: 2,
        type: 'FULL_CREDIT',
        ruleSetOperatorAnd: true,
        manualInstruction: '',
        ruleSets: [
          {
            ruleOperatorAnd: true,
            rules: [{ method: 'IS_EMPTY' }]
          }
        ]
      } as unknown as CodeData;

      const textSimple = ToTextFactory.codeAsText(code, 'SIMPLE');
      expect(textSimple.label).toBe('RICHTIG');

      const textExtended = ToTextFactory.codeAsText(code, 'EXTENDED');
      expect(textExtended.label).toBe('richtig');
    });

    test('EXTENDED includes rule set prefix when multiple ruleSets exist', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: false,
        ruleSets: [
          { ruleOperatorAnd: true, rules: [{ method: 'IS_NULL' }] },
          { ruleOperatorAnd: true, rules: [{ method: 'IS_EMPTY' }] }
        ]
      } as unknown as CodeData;

      const asText = ToTextFactory.codeAsText(code, 'EXTENDED');
      expect(asText.ruleSetDescriptions[0]).toContain('Regelset 1:');
      expect(asText.ruleSetDescriptions[1]).toContain('Regelset 2:');
    });

    test('EXTENDED renders numeric range and validates order', () => {
      const ok: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: true,
        ruleSets: [
          {
            ruleOperatorAnd: true,
            rules: [{ method: 'NUMERIC_RANGE', parameters: [1, 3] }]
          }
        ]
      } as unknown as CodeData;
      const okText = ToTextFactory.codeAsText(ok, 'EXTENDED')
        .ruleSetDescriptions[0];
      expect(okText).toContain("Wert größer als '1'");
      expect(okText).toContain("Wert ist maximal '3'");

      const invalid: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: true,
        ruleSets: [
          {
            ruleOperatorAnd: true,
            rules: [{ method: 'NUMERIC_RANGE', parameters: [3, 3] }]
          }
        ]
      } as unknown as CodeData;
      const invalidText = ToTextFactory.codeAsText(invalid, 'EXTENDED')
        .ruleSetDescriptions[0];
      expect(invalidText).toContain('VERGLEICHSWERTE UNGÜLTIG');
    });

    test('special code types ignore rules and return fixed text', () => {
      const residual: CodeData = {
        id: 1,
        score: 0,
        type: 'RESIDUAL',
        ruleSetOperatorAnd: true,
        ruleSets: [{ ruleOperatorAnd: true, rules: [{ method: 'IS_EMPTY' }] }]
      } as unknown as CodeData;
      expect(
        ToTextFactory.codeAsText(residual, 'EXTENDED').ruleSetDescriptions[0]
      ).toContain('Alle anderen Antworten.');

      const intendedIncomplete: CodeData = {
        id: 1,
        score: 0,
        type: 'INTENDED_INCOMPLETE',
        ruleSetOperatorAnd: true,
        ruleSets: [{ ruleOperatorAnd: true, rules: [{ method: 'IS_EMPTY' }] }]
      } as unknown as CodeData;
      expect(
        ToTextFactory.codeAsText(intendedIncomplete, 'EXTENDED')
          .ruleSetDescriptions[0]
      ).toContain('Kodierung soll unvollständig sein.');
    });

    test('EXTENDED appends connect and array position text', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: true,
        ruleSets: [
          {
            ruleOperatorAnd: true,
            valueArrayPos: 'SUM',
            rules: [{ method: 'IS_EMPTY' }, { method: 'IS_NULL' }]
          }
        ]
      } as unknown as CodeData;

      const text = ToTextFactory.codeAsText(code, 'EXTENDED')
        .ruleSetDescriptions[0];
      expect(text).toContain('UND-Verknüpfung');
      expect(text).toContain('A S');
    });

    test('SIMPLE inserts connectors between non-MATCH_REGEX rules', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: false,
        ruleSets: [
          {
            ruleOperatorAnd: false,
            rules: [
              { method: 'MATCH', parameters: ['a\nb'] },
              { method: 'IS_EMPTY' }
            ]
          }
        ]
      } as unknown as CodeData;

      const text = ToTextFactory.codeAsText(code, 'SIMPLE')
        .ruleSetDescriptions[0];
      expect(text).toContain('a');
      expect(text).toContain('ODER');
    });

    test('SIMPLE does not insert connector before MATCH_REGEX', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: false,
        ruleSets: [
          {
            ruleOperatorAnd: false,
            rules: [
              { method: 'IS_EMPTY' },
              { method: 'MATCH_REGEX', parameters: ['a'] }
            ]
          }
        ]
      } as unknown as CodeData;

      const text = ToTextFactory.codeAsText(code, 'SIMPLE')
        .ruleSetDescriptions[0];
      expect(text).not.toContain('\n\nODER\n\n');
      expect(text).toContain('Leerer Wert');
    });

    test('EXTENDED reports unknown rule method', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: false,
        ruleSets: [
          {
            ruleOperatorAnd: false,
            rules: [{ method: '__UNKNOWN__' }]
          }
        ]
      } as unknown as CodeData;

      const text = ToTextFactory.codeAsText(code, 'EXTENDED')
        .ruleSetDescriptions[0];
      expect(text).toContain("Problem: unbekannte Regel '__UNKNOWN__'");
    });

    test('EXTENDED numeric single-value rule reports wrong parameter count', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: false,
        ruleSets: [
          {
            ruleOperatorAnd: false,
            rules: [{ method: 'NUMERIC_MIN', parameters: [1, 2] }]
          }
        ]
      } as unknown as CodeData;

      const text = ToTextFactory.codeAsText(code, 'EXTENDED')
        .ruleSetDescriptions[0];
      expect(text).toContain('FALSCHE PARAMETERZAHL');
    });

    test('EXTENDED appends numeric array position as A<number>', () => {
      const code: CodeData = {
        id: 1,
        score: 0,
        type: 'UNSET',
        label: 'X',
        ruleSetOperatorAnd: false,
        ruleSets: [
          {
            ruleOperatorAnd: false,
            valueArrayPos: 0,
            rules: [{ method: 'IS_EMPTY' }]
          }
        ]
      } as unknown as CodeData;

      const text = ToTextFactory.codeAsText(code, 'EXTENDED')
        .ruleSetDescriptions[0];
      expect(text).toContain('(A1)');
    });
  });

  describe('in English (#187)', () => {
    const code = (data: object): CodeData => ({
      id: 1, score: 1, ruleSetOperatorAnd: false, manualInstruction: '', ...data
    }) as unknown as CodeData;

    test('codeAsText SIMPLE writes the code type, the values and the connectors in English', () => {
      const text = ToTextFactory.codeAsText(code({
        type: 'FULL_CREDIT',
        ruleSets: [{
          ruleOperatorAnd: true,
          rules: [{ method: 'MATCH', parameters: ['a\nb'] }, { method: 'IS_EMPTY' }]
        }]
      }), 'SIMPLE', 'en');

      expect(text.label).toBe('CORRECT');
      expect(text.ruleSetDescriptions).toEqual(['a\nOR\nb\n\nAND\n\nEmpty value']);
    });

    test('codeAsText EXTENDED keeps the markers the studio splits at', () => {
      const text = ToTextFactory.codeAsText(code({
        type: 'UNSET',
        label: 'X',
        ruleSets: [
          { ruleOperatorAnd: false, rules: [] },
          {
            ruleOperatorAnd: true,
            valueArrayPos: 0,
            rules: [{ method: 'NUMERIC_FULL_RANGE', parameters: [1, 3] }, { method: 'IS_TRUE', fragment: 0 }]
          }
        ]
      }), 'EXTENDED', 'en');

      expect(text.ruleSetDescriptions).toEqual([
        'Rule set 1: No rules defined.',
        "Rule set 2: (R1) Value is at least '1' and at most '3'; (R2) Value is TRUE - F1 (AND link; A1)"
      ]);
    });

    test('sourceAsText, processingAsText and varInfoAsText write English', () => {
      expect(ToTextFactory.sourceAsText('s', 'SUM_SCORE' as SourceType, ['a', 'b'], {
        processing: ['TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL']
      } as unknown as VariableSourceParameters, 'en')).toBe(
        "Scores of variables 'a, b' summed (if at least one partial response is coded regularly: " +
        'displayed source responses as 0)'
      );
      expect(ToTextFactory.processingAsText(['IGNORE_CASE'], '(x)', 'en')).toBe(
        'Upper/lower case is ignored; An expression was set that extracts parts of the response before coding ' +
        "(fragmenting): '(x)'"
      );
      expect(ToTextFactory.varInfoAsText({
        id: 'v', type: 'number', format: 'latex', multiple: true, values: [{ value: true }]
      } as unknown as VariableInfo, 'en')).toEqual([
        'Data type: Number (floating point); Format: Mathematical formula in LaTeX format; list/multiple',
        'Possible values: "Yes/true"'
      ]);
    });

    test('CodingSchemeTextFactory.asText passes the language on', () => {
      const [variable] = CodingSchemeTextFactory.asText([{
        id: 'v',
        sourceType: 'BASE',
        processing: ['IGNORE_CASE'],
        codes: [code({ type: 'NO_CREDIT', ruleSets: [{ ruleOperatorAnd: false, rules: [{ method: 'IS_NULL' }] }] })]
      }] as never, 'SIMPLE', 'en');

      expect(variable.source).toBe("Base variable 'v'");
      expect(variable.processing).toBe('Upper/lower case is ignored');
      expect(variable.codes[0]).toMatchObject({ label: 'INCORRECT', ruleSetDescriptions: ['Value is NULL'] });
    });

    // Every value of a type from the specifications: the object does not compile while one is missing or extra,
    // so a value the specification adds is tested here at once.
    const allOf = <T extends string>(values: Record<T, true>): T[] => Object.keys(values) as T[];
    const methods = allOf<RuleMethod>({
      MATCH: true,
      MATCH_REGEX: true,
      NUMERIC_MATCH: true,
      NUMERIC_RANGE: true,
      NUMERIC_FULL_RANGE: true,
      NUMERIC_LESS_THAN: true,
      NUMERIC_MORE_THAN: true,
      NUMERIC_MAX: true,
      NUMERIC_MIN: true,
      IS_EMPTY: true,
      IS_NULL: true,
      IS_TRUE: true,
      IS_FALSE: true
    });
    const codeTypes = allOf<CodeType>({
      UNSET: true,
      FULL_CREDIT: true,
      PARTIAL_CREDIT: true,
      NO_CREDIT: true,
      TO_CHECK: true,
      INTENDED_INCOMPLETE: true,
      RESIDUAL: true,
      RESIDUAL_AUTO: true
    });
    const sourceTypes = allOf<SourceType>({
      BASE: true,
      BASE_NO_VALUE: true,
      MANUAL: true,
      COPY_VALUE: true,
      CONCAT_CODE: true,
      SUM_CODE: true,
      SUM_SCORE: true,
      UNIQUE_VALUES: true,
      SOLVER: true
    });
    const sourceProcessing = allOf<SourceProcessingType>({
      TO_LOWER_CASE: true,
      TO_NUMBER: true,
      REMOVE_ALL_SPACES: true,
      REMOVE_DISPENSABLE_SPACES: true,
      TAKE_DISPLAYED_AS_VALUE_CHANGED: true,
      TAKE_EMPTY_AS_VALID: true,
      TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL: true,
      TAKE_EMPTY_AS_ZERO_IF_PARTIAL: true,
      TAKE_NOT_REACHED_AS_ZERO_IF_PARTIAL: true,
      SORT: true,
      TAKE_NOT_REACHED_AS_VALUE_CHANGED: true
    });
    const processing = allOf<ProcessingParameterType>({
      IGNORE_CASE: true,
      IGNORE_ALL_SPACES: true,
      IGNORE_DISPENSABLE_SPACES: true,
      SORT_ARRAY: true,
      REPLAY_REQUIRED: true,
      CODER_TRAINING_REQUIRED: true,
      ATTACHMENT: true
    });
    const varInfoTypes = allOf<VariableInfo['type']>({
      STRING: true,
      INTEGER: true,
      NUMBER: true,
      BOOLEAN: true,
      ATTACHMENT: true,
      JSON: true,
      NO_VALUE: true,
      CODED: true
    });
    const varInfoFormats = allOf<Exclude<VariableInfo['format'], ''>>({
      TEXT_SELECTION: true,
      IMAGE: true,
      CAPTURE_IMAGE: true,
      AUDIO: true,
      GGB_FILE: true,
      NON_NEGATIVE: true,
      LATEX: true,
      MATH_ML: true,
      MATH_TABLE: true,
      MATH_TEXT_MIX: true,
      GGB_VARIABLE: true,
      CHEM_ELEMENT_SYMBOLS: true,
      CHEM_MOLECULE: true
    });
    const stringsIn = (value: unknown): string[] => {
      if (typeof value === 'string') return [value];
      return value && typeof value === 'object' ? Object.values(value).flatMap(stringsIn) : [];
    };
    const codeTexts = (codeMethods: string[], language?: string): unknown[] => codeTypes.flatMap(type => [
      [], [3], [1, 2], [2, 1], ['x'], ['x', 1]
    ].flatMap(parameters => (['SIMPLE', 'EXTENDED'] as const).map(mode => ToTextFactory.codeAsText(code({
      type,
      ruleSets: [{ ruleOperatorAnd: true, rules: [] }, {
        ruleOperatorAnd: false, rules: codeMethods.map(method => ({ method, parameters }))
      }]
    }), mode, language))));
    const sourceTexts = (types: string[], language?: string): string[] => types.flatMap(type => [[], ['a']]
      .map(sources => ToTextFactory.sourceAsText('v', type as SourceType, sources, {
        processing: sourceProcessing
      } as unknown as VariableSourceParameters, language)));
    const varInfoTexts = (types: string[], formats: string[], language?: string): string[][] => types
      .flatMap(type => formats.map(format => ToTextFactory.varInfoAsText({
        id: 'v',
        type,
        format,
        multiple: true,
        nullable: true,
        valuesComplete: true,
        page: 'p',
        values: [{ value: true }, { value: false }],
        valuePositionLabels: ['x']
      } as unknown as VariableInfo, language)));

    // Every text the package writes for valid values: all rule methods, code types, source types, processing values,
    // VariableInfo types and formats of the specifications.
    const validTexts = (language?: string): string[] => [
      ...codeTexts(methods, language),
      ...sourceTexts(sourceTypes, language),
      ToTextFactory.processingAsText(processing, '(x)', language),
      ...varInfoTexts(varInfoTypes, varInfoFormats, language)
    ].flatMap(stringsIn);
    // And the texts for values no specification knows.
    const allTexts = (language?: string): string[] => [
      ...validTexts(language),
      ...[
        ...codeTexts(['OTHER'], language),
        ...sourceTexts(['OTHER', ''], language),
        ToTextFactory.processingAsText(['OTHER'] as never, undefined, language),
        ...varInfoTexts(['other'], ['other'], language)
      ].flatMap(stringsIn)
    ];

    test('has a text of its own for every valid value', () => {
      [undefined, 'en'].forEach(language => {
        validTexts(language).forEach(text => {
          expect(text).not.toMatch(/unbekannt|Unbekannt|unknown|Unknown|\?\?|undefined/);
        });
      });
    });

    const wordsIn = (texts: string[]): Set<string> => new Set(texts.flatMap(text => text.match(/\p{L}{2,}/gu) ?? []));

    test('leaves no German word in the English texts', () => {
      const englishTexts = allTexts('en');
      const germanWords = wordsIn(allTexts());
      const sharedWords = [...wordsIn(englishTexts)].filter(word => germanWords.has(word)).sort();

      expect(englishTexts.join('\n')).not.toMatch(/[äöüÄÖÜß]/);
      // Names, values from the test data and words that both languages spell alike.
      expect(sharedWords).toEqual(['Audio', 'Codes', 'Format', 'GeoGebra', 'JSON', 'LaTeX', 'MathML', 'NULL', 'OTHER',
        'Problem', 'Scores', 'String', 'Text', 'Variable', 'in', 'null', 'other', 'separate', 'unique']);
    });

    test('takes no inherited member of a table for a text', () => {
      expect(ToTextFactory.processingAsText(['constructor'] as never)).toBe(
        "?? unbekannter Wert für Prozessparameter 'constructor'"
      );
    });

    test('an unknown language gives German', () => {
      const text = ToTextFactory.codeAsText(code({ type: 'FULL_CREDIT', ruleSets: [] }), 'SIMPLE', 'fr');
      expect(text.label).toBe('RICHTIG');
    });
  });
});
