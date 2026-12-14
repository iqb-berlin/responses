import {
  CodeData,
  DeriveConcatDelimiter,
  ProcessingParameterType,
  SourceProcessingType,
  SourceType,
  VariableSourceParameters
} from '@iqbspecs/coding-scheme';
import { ResponseValueSingleType } from '@iqbspecs/response/response.interface.js';
import { VariableInfoInput } from '../variable-info.js';
import { CodeAsText, CodingToTextMode } from '../coding-interfaces.js';
import { CodingFactory } from '../coding-factory.js';
import { normalizeVariableInfoFormat, normalizeVariableInfoType } from '../normalize/variable-info-spelling.js';
import { textsFor, ToTextTexts } from './to-text-texts.js';

type RuleData = {
  method: string;
  parameters?: unknown[];
  fragment?: number;
};

// Looks up a key that comes from the coding scheme; inherited members such as 'constructor' are no key.
const lookup = (table: object, key: string): string | undefined => (
  Object.prototype.hasOwnProperty.call(table, key) ? (table as Record<string, string>)[key] : undefined
);

export abstract class ToTextFactory {
  private static getCodeType(code: CodeData): string {
    return code.type || 'UNSET';
  }

  private static getCodeLabel(
    code: CodeData,
    mode: CodingToTextMode,
    texts: ToTextTexts
  ): string | undefined {
    const codeType = ToTextFactory.getCodeType(code);
    const codeLabel =
      codeType === 'UNSET' ?
        code.label :
        lookup(texts.codeLabel, codeType);
    return mode === 'SIMPLE' && codeType !== 'UNSET' ?
      codeLabel?.toUpperCase() :
      codeLabel;
  }

  private static buildRuleSetPrefix(
    ruleSetCount: number,
    ruleSetIndex: number,
    mode: CodingToTextMode,
    texts: ToTextTexts
  ): string {
    return ruleSetCount > 1 && mode === 'EXTENDED' ?
      texts.ruleSetPrefix(ruleSetIndex + 1) :
      '';
  }

  private static buildEmptyRuleSetText(
    prefix: string,
    mode: CodingToTextMode,
    texts: ToTextTexts,
    hasRules?: boolean
  ): string | null {
    if (mode !== 'EXTENDED') return null;
    if (hasRules) return null;
    return `${prefix}${texts.noRules}`;
  }

  private static buildSpecialCodeTypeText(
    codeType: string,
    prefix: string,
    texts: ToTextTexts
  ): string | null {
    switch (codeType) {
      case 'RESIDUAL':
      case 'RESIDUAL_AUTO':
        return `${prefix}${texts.allOtherResponses}`;

      case 'INTENDED_INCOMPLETE':
        return `${prefix}${texts.intendedIncomplete}`;

      default:
        return null;
    }
  }

  private static appendMatchRuleText(
    description: string,
    method: string,
    parameter: string,
    mode: CodingToTextMode,
    texts: ToTextTexts
  ): string {
    if (mode === 'SIMPLE') {
      if (method === 'MATCH') {
        return description + parameter.replace(/[\r\n]/g, `\n${texts.or}\n`);
      }
      // Note: MATCH_REGEX is ignored in 'SIMPLE'-mode.
      return description;
    }

    const formattedParameter = parameter.replace(/\n/g, "', '");
    const ruleText = lookup(texts.codeRule, method) || texts.unknownRule;
    return `${description}${ruleText} '${formattedParameter}'`;
  }

  private static appendNumericSingleValueRuleText(
    description: string,
    method: string,
    texts: ToTextTexts,
    parameters?: unknown[]
  ): string {
    if (parameters?.length === 1) {
      const compareValue = CodingFactory.getValueAsNumber(
        parameters[0] as ResponseValueSingleType
      );
      return (
        description +
        (compareValue === null ?
          texts.comparisonValueNotNumeric :
          `${lookup(texts.codeRule, method)} '${compareValue}'`)
      );
    }

    return `${description}${texts.wrongParameterCount}`;
  }

  private static appendNumericRangeRuleText(
    description: string,
    method: string,
    texts: ToTextTexts,
    parameters?: unknown[]
  ): string {
    if (parameters?.length !== 2) return description;

    const [lowerLimit, upperLimit] = parameters.map(v => CodingFactory.getValueAsNumber(v as ResponseValueSingleType)
    );
    if (lowerLimit === null || upperLimit === null) {
      return `${description}${texts.comparisonValueNotNumeric}`;
    }
    if (lowerLimit >= upperLimit) {
      return `${description}${texts.comparisonValuesInvalid}`;
    }

    return description + (method === 'NUMERIC_RANGE' ?
      texts.numericRange(lowerLimit, upperLimit) :
      texts.numericFullRange(lowerLimit, upperLimit));
  }

  private static buildRuleIndexPrefix(
    hasMultipleRules: boolean,
    ruleIndex: number,
    mode: CodingToTextMode
  ): string {
    if (!hasMultipleRules) return '';
    return mode === 'EXTENDED' ?
      `${ruleIndex > 0 ? '; ' : ''}(R${ruleIndex + 1}) ` :
      '';
  }

  private static appendRuleText(
    description: string,
    rule: RuleData,
    ruleIndex: number,
    ruleCount: number,
    mode: CodingToTextMode,
    texts: ToTextTexts
  ): string {
    const hasMultipleRules = ruleCount > 1;
    let text =
      description +
      ToTextFactory.buildRuleIndexPrefix(hasMultipleRules, ruleIndex, mode);

    switch (rule.method) {
      case 'MATCH':
      case 'MATCH_REGEX':
        if (rule.parameters?.[0] && typeof rule.parameters[0] === 'string') {
          text = ToTextFactory.appendMatchRuleText(
            text,
            rule.method,
            rule.parameters[0],
            mode,
            texts
          );
        } else {
          text += texts.wrongParameterCountOrType;
        }
        break;

      case 'NUMERIC_MATCH':
      case 'NUMERIC_LESS_THAN':
      case 'NUMERIC_MORE_THAN':
      case 'NUMERIC_MAX':
      case 'NUMERIC_MIN':
        text = ToTextFactory.appendNumericSingleValueRuleText(
          text,
          rule.method,
          texts,
          rule.parameters
        );
        break;

      case 'NUMERIC_RANGE':
      case 'NUMERIC_FULL_RANGE':
        text = ToTextFactory.appendNumericRangeRuleText(
          text,
          rule.method,
          texts,
          rule.parameters
        );
        break;

      case 'IS_EMPTY':
      case 'IS_NULL':
      case 'IS_TRUE':
      case 'IS_FALSE':
        text += `${lookup(texts.codeRule, rule.method)}`;
        break;

      default:
        text += `${text.length > 0 ? '; ' : ''}${texts.unknownRuleProblem(rule.method)}`;
    }

    if (typeof rule.fragment === 'number' && rule.fragment >= 0) {
      text += ` - F${rule.fragment + 1}`;
    }

    return text;
  }

  private static appendSimpleModeConnectorIfNeeded(
    description: string,
    mode: CodingToTextMode,
    ruleCount: number,
    ruleIndex: number,
    ruleOperatorAnd: boolean,
    texts: ToTextTexts,
    nextRuleMethod?: string
  ): string {
    const hasMultipleRules = ruleCount > 1;
    const isNotLastRule = ruleCount > ruleIndex + 1;
    if (mode !== 'SIMPLE' || !hasMultipleRules || !isNotLastRule) return description;

    const isDifferentMethod = nextRuleMethod !== 'MATCH_REGEX';
    if (!isDifferentMethod) return description;

    const operator = ruleOperatorAnd ? texts.and : texts.or;
    return `${description}\n\n${operator}\n\n`;
  }

  private static buildConnectAndArrayPosText(
    ruleCount: number,
    mode: CodingToTextMode,
    ruleOperatorAnd: boolean,
    texts: ToTextTexts,
    valueArrayPos?: unknown
  ): string {
    const connectText =
      ruleCount > 1 && mode === 'EXTENDED' ?
        `${ruleOperatorAnd ? texts.andLink : texts.orLink}` :
        '';

    const arrayPosMapping: Record<string, string> = {
      SUM: 'A S',
      LENGTH: 'A L',
      ANY_OPEN: 'A O'
    };

    const arrayPosText =
      typeof valueArrayPos === 'number' && valueArrayPos >= 0 ?
        `A${valueArrayPos + 1}` :
        (typeof valueArrayPos === 'string' ?
          lookup(arrayPosMapping, valueArrayPos) :
          '') || '';

    if (!connectText && !arrayPosText) return '';

    return ` (${connectText}${
      connectText && arrayPosText ? '; ' : ''
    }${arrayPosText})`;
  }

  /**
   * Describes where a variable's value comes from.
   * @param language 'de' or 'en'; German for none or an unknown one.
   */
  static sourceAsText(
    variableId: string,
    sourceType: SourceType,
    sources: string[],
    parameters?: VariableSourceParameters,
    language?: string
  ): string {
    const texts = textsFor(language);
    // TAKE_EMPTY_AS_VALID acts on BASE only (normalize/response-status.ts), the other two on MANUAL as well.
    const baseProcessingText = (withEmptyAsValid: boolean): string => {
      const descriptions: string[] =
        parameters?.processing
          ?.filter(key => lookup(texts.baseProcessing, key) && (withEmptyAsValid || key !== 'TAKE_EMPTY_AS_VALID'))
          .map(key => lookup(texts.baseProcessing, key) as string) || [];
      return descriptions.length > 0 ? ` (${descriptions.join('; ')})` : '';
    };
    let returnText;
    switch (sourceType) {
      case 'BASE':
        returnText = `${texts.baseVariable(variableId)}${baseProcessingText(true)}`;
        break;
      case 'BASE_NO_VALUE':
        returnText = texts.baseNoValue(variableId);
        break;
      case 'MANUAL':
        returnText = `${texts.manual((sources ?? []).join(', '))}${baseProcessingText(false)}`;
        break;
      case 'COPY_VALUE':
        returnText = sources?.length ?
          texts.copyOf(sources[0]) :
          texts.copyWithoutSource;
        break;
      case 'CONCAT_CODE':
        returnText = texts.concatCodes(
          sources.join(', '),
          DeriveConcatDelimiter,
          !!parameters?.processing?.includes('SORT')
        );
        break;
      case 'SUM_CODE':
        returnText = texts.sumCodes(sources.join(', '));
        break;
      case 'UNIQUE_VALUES': {
        const parameterTextsUniqueValues = Object.entries(
          texts.uniqueValuesProcessing
        )
          .filter(([key]) => parameters?.processing?.includes(key as SourceProcessingType)
          )
          .map(([, message]) => message);

        const parameterTextUniqueValues =
          parameterTextsUniqueValues.length > 0 ?
            ` (${parameterTextsUniqueValues.join('; ')})` :
            '';

        returnText = `${texts.uniqueValues(sources.join(', '))}${parameterTextUniqueValues}`;
        break;
      }
      case 'SOLVER': {
        const parameterTextSolver =
          parameters && parameters.solverExpression ?
            `"${parameters.solverExpression}"` :
            texts.solverExpressionMissing;
        returnText = texts.solver(sources.join(', '), parameterTextSolver);
        break;
      }
      case 'SUM_SCORE':
        returnText = texts.sumScores(sources.join(', '));
        break;
      default:
        // Every source type of the specification has its case above, so a new one does not compile without
        // its text. At runtime this is left for invalid input, such as an empty source type.
        sourceType satisfies never;
        returnText = texts.unknownSource;
    }
    if (['SUM_SCORE', 'SUM_CODE', 'CONCAT_CODE'].includes(sourceType)) {
      const replacement = sourceType === 'CONCAT_CODE' ? 'x' : '0';
      const partialDescriptions: string[] = [];
      const concatDescriptions: string[] = [];
      Object.entries(texts.partialSources).forEach(([option, describe]) => {
        if (!parameters?.processing?.includes(option as SourceProcessingType)) return;
        if (sourceType === 'CONCAT_CODE' && option !== 'TAKE_NOT_REACHED_AS_ZERO_IF_PARTIAL') {
          concatDescriptions.push(describe(replacement));
        } else {
          partialDescriptions.push(describe(replacement));
        }
      });
      if (concatDescriptions.length > 0) {
        returnText += texts.partialConcat(concatDescriptions.join('; '));
      }
      if (partialDescriptions.length > 0) {
        returnText += texts.partialCredit(partialDescriptions.join('; '));
      }
    }
    return returnText;
  }

  /**
   * Describes how a response is processed before it is coded.
   * @param language 'de' or 'en'; German for none or an unknown one.
   */
  static processingAsText(
    processing: ProcessingParameterType[],
    fragmenting?: string,
    language?: string
  ): string {
    const texts = textsFor(language);
    let returnText = '';
    if (processing && processing.length > 0) {
      returnText = processing
        .map(t => lookup(texts.processing, t) || texts.unknownProcessing(t))
        .join(', ');
    }
    if (fragmenting) {
      if (returnText.length > 0) returnText += '; ';
      returnText += texts.fragmenting(fragmenting);
    }
    return returnText;
  }

  /**
   * Describes a code with its rule sets.
   * @param mode 'SIMPLE' for the codebook, 'EXTENDED' for a detailed listing.
   * @param language 'de' or 'en'; German for none or an unknown one.
   */
  static codeAsText(
    code: CodeData,
    mode: CodingToTextMode = 'EXTENDED',
    language?: string
  ): CodeAsText {
    const texts = textsFor(language);
    const label = ToTextFactory.getCodeLabel(code, mode, texts);
    return <CodeAsText>{
      id: code.id === null ? 'null' : code.id.toString(10),
      score: code.score,
      ...(label !== undefined ? { label } : {}),
      ruleSetOperatorAnd: code.ruleSetOperatorAnd,
      hasManualInstruction: !!code.manualInstruction,
      ruleSetDescriptions: code.ruleSets?.map((rs, i) => {
        const codeType = ToTextFactory.getCodeType(code);
        const rules = rs.rules || [];
        let description = ToTextFactory.buildRuleSetPrefix(
          code.ruleSets?.length || 0,
          i,
          mode,
          texts
        );

        const emptyRuleSetText = ToTextFactory.buildEmptyRuleSetText(
          description,
          mode,
          texts,
          rules.length > 0
        );
        if (emptyRuleSetText) return emptyRuleSetText;

        const specialCodeTypeText = ToTextFactory.buildSpecialCodeTypeText(
          codeType,
          description,
          texts
        );
        if (specialCodeTypeText) return specialCodeTypeText;

        rules.forEach((r, j) => {
          description = ToTextFactory.appendRuleText(
            description,
            r,
            j,
            rules.length,
            mode,
            texts
          );

          const nextRuleMethod = rules[j + 1]?.method;
          description = ToTextFactory.appendSimpleModeConnectorIfNeeded(
            description,
            mode,
            rules.length,
            j,
            Boolean(rs.ruleOperatorAnd),
            texts,
            nextRuleMethod
          );
        });

        description += ToTextFactory.buildConnectAndArrayPosText(
          rules.length,
          mode,
          Boolean(rs.ruleOperatorAnd),
          texts,
          rs.valueArrayPos
        );

        return description;
      })
    };
  }

  /**
   * Describes a variable: its data type and format, its possible values and where it is located.
   * @param language 'de' or 'en'; German for none or an unknown one.
   */
  static varInfoAsText(varInfo: VariableInfoInput, language?: string): string[] {
    const texts = textsFor(language);
    const returnText: string[] = [];
    const values = varInfo.values ?? [];
    const valuePositionLabels = varInfo.valuePositionLabels ?? [];

    // Helper function: Determine data type and format
    const buildTypeString = (): string => {
      const typeText =
        lookup(texts.varInfoType, normalizeVariableInfoType(varInfo.type)) ||
        texts.unknownValue(`${varInfo.type}`);
      const formatText = varInfo.format ?
        `; ${texts.format}: ${
          lookup(texts.varInfoFormat, normalizeVariableInfoFormat(varInfo.format)) ||
            texts.unknownValue(`${varInfo.format}`)
        }` :
        '';
      const multipleText = varInfo.multiple ? `; ${texts.multiple}` : '';
      const nullableText = varInfo.nullable ? `; ${texts.nullable}` : '';
      return `${texts.dataType}: ${typeText}${formatText}${multipleText}${nullableText}`;
    };

    // Helper function to display possible values.
    const buildValueString = (): string => {
      const valuesText = values
        .map(v => {
          let valueString: string;
          if (typeof v.value === 'number') {
            valueString = v.value.toString(10);
          } else if (typeof v.value === 'string') {
            valueString = v.value;
          } else {
            valueString = v.value ? texts.valueTrue : texts.valueFalse;
          }
          const labelText = v.label ? ` - ${v.label}` : '';
          return `"${valueString}${labelText}"`;
        })
        .join('; ');
      return texts.possibleValues(valuesText);
    };

    returnText.push(buildTypeString());

    if (values.length > 0) {
      returnText.push(buildValueString());
    }

    if (valuePositionLabels.length > 0) {
      returnText.push(texts.valuePositionLabels(valuePositionLabels.join('; ')));
    }

    if (varInfo.valuesComplete) {
      returnText.push(texts.valuesComplete);
    }

    if (varInfo.page) {
      returnText.push(texts.page(varInfo.page));
    }

    return returnText;
  }
}
