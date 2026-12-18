import {
  CodingRule,
  ProcessingParameterType,
  RuleSet,
  TransformedResponseValueType
} from '@iqbspecs/coding-scheme/coding-scheme.interface.js';
import { isMatchRule } from './rule-matcher.js';
import { resolveValueArrayPosMember } from './array-position.js';

export function isMatchRuleSet(
  valueToCheck: TransformedResponseValueType,
  ruleSet: RuleSet,
  isValueArray: boolean,
  codingProcessing: ProcessingParameterType[]
): boolean {
  if (!ruleSet.rules || ruleSet.rules.length === 0) {
    return false;
  }

  const valueMemberToCheck = resolveValueArrayPosMember(
    valueToCheck,
    ruleSet,
    isValueArray
  );

  // Direct factory calls can bypass the legacy scheme loader.
  const position = ruleSet.valueArrayPos === -1 ? 'ANY' : ruleSet.valueArrayPos;
  // A scalar can only supply position zero, even when split into fragments.
  if (typeof position === 'number' && valueMemberToCheck === undefined && (isValueArray || position !== 0)) {
    return false;
  }

  // Check only the addressed input. An empty fragment list means no match,
  // unlike a matched pattern with an absent optional capture.
  const fixedMember = isValueArray && typeof position === 'number';
  const input = fixedMember ? valueMemberToCheck : valueToCheck;
  const unparsed = Array.isArray(input) && (isValueArray && !fixedMember ?
    input.length > 0 && input.every(item => Array.isArray(item) && !item.length) :
    !input.length);
  const evaluate = (value: TransformedResponseValueType, asArray: boolean) => {
    const matches = (rule: CodingRule) => {
      if (unparsed && (rule.fragment ?? -1) >= 0 && rule.method.startsWith('NUMERIC_')) {
        throw new Error('No fragments found for a numeric rule.');
      }
      return isMatchRule(value, rule, asArray, codingProcessing);
    };
    return ruleSet.ruleOperatorAnd ? ruleSet.rules.every(matches) : ruleSet.rules.some(matches);
  };

  if (valueMemberToCheck !== undefined) return evaluate(valueMemberToCheck, false);
  if (!evaluate(valueToCheck, isValueArray)) return false;
  if (isValueArray && Array.isArray(valueToCheck)) {
    if (position === 'ANY_OPEN' && valueToCheck.length > 0) {
      return valueToCheck.some(value => evaluate(value, false));
    }
    if (position === 'ANY' && valueToCheck.length > 1) {
      return valueToCheck.every(value => evaluate(value, false));
    }
  }

  return true;
}
