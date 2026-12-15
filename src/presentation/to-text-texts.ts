// The texts of ToTextFactory, one table per language. German is the default. The .NET port
// (Presentation.cs) writes the same German texts, and the parity checks compare both: a German text
// changes in both places at once. Parameters, labels and expressions from the coding scheme or the
// VariableInfo, and the markers other programs split at ("; (R2) ", " - F1", "A1", "A S"),
// are not part of these tables.

import type {
  CodeType, ProcessingParameterType, RuleMethod, SourceProcessingType
} from '@iqbspecs/coding-scheme';
import type { VariableInfo } from '@iqbspecs/variable-info/variable-info.interface.js';

// Keys taken from the types of the specifications: a type, format, rule, code type or processing value the
// specification adds needs its text before this compiles. The source types are checked in sourceAsText.
type VarInfoTypeKey = VariableInfo['type'];
type VarInfoFormatKey = Exclude<VariableInfo['format'], ''>;
// Range rules are written as whole sentences (numericRange, numericFullRange).
type CodeRuleKey = Exclude<RuleMethod, 'NUMERIC_RANGE' | 'NUMERIC_FULL_RANGE'>;
type CodeLabelKey = CodeType;
type BaseProcessingKey = Extract<SourceProcessingType,
  'TAKE_DISPLAYED_AS_VALUE_CHANGED' | 'TAKE_EMPTY_AS_VALID' | 'TAKE_NOT_REACHED_AS_VALUE_CHANGED'>;
type UniqueValuesProcessingKey = Extract<SourceProcessingType,
  'REMOVE_ALL_SPACES' | 'REMOVE_DISPENSABLE_SPACES' | 'TO_NUMBER' | 'TO_LOWER_CASE'>;
type PartialSourceKey = Extract<SourceProcessingType, `${string}_IF_PARTIAL`>;
type ProcessingKey = ProcessingParameterType;

// Every language has to name every key: a text added to German without its translation does not compile.
export interface ToTextTexts {
  // Keyed by the VariableInfo 2.x spelling; values in 1.x spelling are normalized before the lookup.
  varInfoType: Readonly<Record<VarInfoTypeKey, string>>;
  varInfoFormat: Readonly<Record<VarInfoFormatKey, string>>;
  codeRule: Readonly<Record<CodeRuleKey, string>>;
  codeLabel: Readonly<Record<CodeLabelKey, string>>;
  ruleSetPrefix: (ruleSetNumber: number) => string;
  noRules: string;
  allOtherResponses: string;
  intendedIncomplete: string;
  unknownRule: string;
  unknownRuleProblem: (method: string) => string;
  comparisonValueNotNumeric: string;
  comparisonValuesInvalid: string;
  wrongParameterCount: string;
  wrongParameterCountOrType: string;
  // NUMERIC_RANGE (lower limit excluded) and NUMERIC_FULL_RANGE (both limits included).
  numericRange: (lower: number, upper: number) => string;
  numericFullRange: (lower: number, upper: number) => string;
  and: string;
  or: string;
  andLink: string;
  orLink: string;
  baseVariable: (variableId: string) => string;
  baseNoValue: (variableId: string) => string;
  manual: (sources: string) => string;
  // For BASE; for MANUAL without TAKE_EMPTY_AS_VALID, which acts on BASE only.
  baseProcessing: Readonly<Record<BaseProcessingKey, string>>;
  copyOf: (source: string) => string;
  copyWithoutSource: string;
  concatCodes: (sources: string, delimiter: string, sorted: boolean) => string;
  sumCodes: (sources: string) => string;
  uniqueValues: (sources: string) => string;
  uniqueValuesProcessing: Readonly<Record<UniqueValuesProcessingKey, string>>;
  solver: (sources: string, expression: string) => string;
  solverExpressionMissing: string;
  sumScores: (sources: string) => string;
  unknownSource: string;
  // Group the enabled replacements by the conditions for applying them.
  partialSources: Readonly<Record<PartialSourceKey, (replacement: string) => string>>;
  partialCredit: (descriptions: string) => string;
  partialConcat: (descriptions: string) => string;
  processing: Readonly<Record<ProcessingKey, string>>;
  unknownProcessing: (value: string) => string;
  fragmenting: (expression: string) => string;
  unknownValue: (value: string) => string;
  dataType: string;
  format: string;
  multiple: string;
  nullable: string;
  valueTrue: string;
  valueFalse: string;
  possibleValues: (values: string) => string;
  valuePositionLabels: (labels: string) => string;
  valuesComplete: string;
  page: (page: string) => string;
}

// The single rules, which the German range sentences are built from as well.
const DE_CODE_RULE: ToTextTexts['codeRule'] = {
  MATCH: 'Übereinstimmung (Zahl/Text) mit',
  MATCH_REGEX: 'Übereinstimmung (reg. Ausdruck) mit',
  NUMERIC_MATCH: 'Übereinstimmung (numerisch) mit',
  NUMERIC_LESS_THAN: 'Wert geringer als',
  NUMERIC_MORE_THAN: 'Wert größer als',
  NUMERIC_MAX: 'Wert ist maximal',
  NUMERIC_MIN: 'Wert ist mindestens',
  IS_EMPTY: 'Leerer Wert',
  IS_NULL: 'Wert ist NULL',
  IS_TRUE: 'Wert ist WAHR',
  IS_FALSE: 'Wert ist FALSCH'
};

const DE: ToTextTexts = {
  varInfoType: {
    STRING: 'String/Text',
    INTEGER: 'Ganze Zahl',
    NUMBER: 'Zahl (Fließkomma)',
    BOOLEAN: 'Ja/Nein',
    ATTACHMENT: 'Datei',
    JSON: 'Daten im JSON-Format',
    NO_VALUE: 'Ohne Antwortwert',
    CODED: 'Kodierter Wert'
  },
  varInfoFormat: {
    TEXT_SELECTION: 'Textmarkierung',
    IMAGE: 'Bild',
    CAPTURE_IMAGE: 'Foto',
    AUDIO: 'Sprachaufnahme',
    GGB_FILE: 'GeoGebra-Definition',
    GGB_VARIABLE: 'GeoGebra-Variable',
    NON_NEGATIVE: 'Nicht negativ',
    LATEX: 'Mathematische Formel im LaTeX-Format',
    MATH_ML: 'Mathematische Formel im Html-Format, MathML eingebettet',
    MATH_TABLE: 'Tabelle mit Zahlen für Rechenkästchen (JSON)',
    MATH_TEXT_MIX: 'Text und mathematische Formeln gemischt',
    // Added in VariableInfo 2.1, which has no 1.x spelling for them.
    CHEM_ELEMENT_SYMBOLS: 'Chemische Elementsymbole (durch Leerzeichen getrennt)',
    CHEM_MOLECULE: 'Molekül mit Bild (JSON)'
  },
  codeRule: DE_CODE_RULE,
  codeLabel: {
    UNSET: '-',
    FULL_CREDIT: 'richtig',
    PARTIAL_CREDIT: 'teilweise richtig',
    NO_CREDIT: 'falsch',
    TO_CHECK: 'zu prüfen',
    INTENDED_INCOMPLETE: 'absichtlich unvollständig',
    RESIDUAL: 'falsch',
    RESIDUAL_AUTO: 'falsch'
  },
  ruleSetPrefix: ruleSetNumber => `Regelset ${ruleSetNumber}: `,
  noRules: 'Keine Regeln definiert.',
  allOtherResponses: 'Alle anderen Antworten.',
  intendedIncomplete: 'Kodierung soll unvollständig sein.',
  unknownRule: 'Unbekannte Regel',
  unknownRuleProblem: method => `Problem: unbekannte Regel '${method}'`,
  comparisonValueNotNumeric: 'VERGLEICHSWERT NICHT NUMERISCH',
  comparisonValuesInvalid: 'VERGLEICHSWERTE UNGÜLTIG',
  wrongParameterCount: 'FALSCHE PARAMETERZAHL',
  wrongParameterCountOrType: 'FALSCHE PARAMETERZAHL/TYPFEHLER',
  numericRange: (lower, upper) => `${DE_CODE_RULE.NUMERIC_MORE_THAN} '${lower}' und ` +
    `${DE_CODE_RULE.NUMERIC_MAX} '${upper}'`,
  numericFullRange: (lower, upper) => `${DE_CODE_RULE.NUMERIC_MIN} '${lower}' und ` +
    `${DE_CODE_RULE.NUMERIC_MAX} '${upper}'`,
  and: 'UND',
  or: 'ODER',
  andLink: 'UND-Verknüpfung',
  orLink: 'ODER-Verknüpfung',
  baseVariable: variableId => `Basisvariable '${variableId}'`,
  baseNoValue: variableId => `Basisvariable '${variableId}' ohne Wert`,
  manual: sources => `Manuelle Kodierung von Variablen '${sources}'`,
  baseProcessing: {
    TAKE_DISPLAYED_AS_VALUE_CHANGED: 'angezeigt gilt als geändert',
    TAKE_EMPTY_AS_VALID: 'leerer Wert ist gültig',
    TAKE_NOT_REACHED_AS_VALUE_CHANGED: 'nicht erreicht gilt als geändert'
  },
  copyOf: source => `Kopie von Variable '${source}'`,
  copyWithoutSource: 'Kopie, aber keine Quelle angegeben',
  concatCodes: (sources, delimiter, sorted) => `Codes von Variablen '${sources}' aneinandergehängt ` +
    `mit Trennzeichen '${delimiter}'${sorted ? ' (sortiert)' : ''}`,
  sumCodes: sources => `Codes von Variablen '${sources}' summiert`,
  uniqueValues: sources => `Prüft, ob die Werte der Variablen '${sources}' unique/einzigartig sind`,
  uniqueValuesProcessing: {
    REMOVE_ALL_SPACES: 'alle Leerzeichen werden entfernt',
    REMOVE_DISPENSABLE_SPACES: 'alle Leerzeichen vorn und hinten sowie die doppelten werden entfernt',
    TO_NUMBER: 'Umwandlung vorher in numerischen Wert',
    TO_LOWER_CASE: 'Umwandlung vorher in Kleinbuchstaben'
  },
  solver: (sources, expression) => `Werte von Variablen '${sources}' werden über einen mathematischen ` +
    `Ausdruck verknüpft (Ausdruck: ${expression})`,
  solverExpressionMissing: 'FEHLT',
  sumScores: sources => `Scores von Variablen '${sources}' summiert`,
  unknownSource: 'Unbekannte Quelle',
  partialSources: {
    TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL: replacement => `angezeigte Quellantworten als ${replacement}`,
    TAKE_EMPTY_AS_ZERO_IF_PARTIAL: replacement => `leere ungültige Quellantworten als ${replacement}`,
    TAKE_NOT_REACHED_AS_ZERO_IF_PARTIAL: replacement => `nicht erreichte Quellantworten als ${replacement}`
  },
  partialCredit: descriptions => ` (bei mindestens einer regulär kodierten Teilantwort: ${descriptions})`,
  partialConcat: descriptions => ' (bei mindestens einer regulär oder absichtlich unvollständig ' +
    `kodierten Teilantwort mit Code: ${descriptions})`,
  processing: {
    REPLAY_REQUIRED: 'Zur Kodierung muss die Antwort mit der Aufgabe angezeigt werden (Replay)',
    IGNORE_CASE: 'Groß-/Kleinschreibung wird ignoriert',
    IGNORE_ALL_SPACES: 'Entfernen aller Leerzeichen vor Kodierung',
    IGNORE_DISPENSABLE_SPACES: 'Entfernen unnötiger Leerzeichen vor Kodierung',
    SORT_ARRAY: 'Sortieren von Listenwerten vor Kodierung',
    ATTACHMENT: 'Zur Kodierung ist eine separate Datei erforderlich (Bild, Audio)',
    CODER_TRAINING_REQUIRED: 'Erhöhter Schulungsaufwand für die Kodierung'
  },
  unknownProcessing: value => `?? unbekannter Wert für Prozessparameter '${value}'`,
  // The line break and the indentation have always been part of this text, in .NET as well.
  fragmenting: expression => 'Es wurde ein Ausdruck festgelegt, mit dem Teile der Antwort\n' +
    `        vor der Kodierung extrahiert werden (Fragmentierung): '${expression}'`,
  unknownValue: value => `unbekannt "${value}"`,
  dataType: 'Datentyp',
  format: 'Format',
  multiple: 'Liste/mehrfach',
  nullable: '"null"-Wert möglich',
  valueTrue: 'Ja/Wahr',
  valueFalse: 'Nein/Falsch',
  possibleValues: values => `Mögliche Werte: ${values}`,
  valuePositionLabels: labels => `Bezeichnungen der Werte-Positionen in der Liste: ${labels}`,
  valuesComplete: 'Es sind keine anderen als die gelisteten Werte möglich (geschlossenes Format).',
  page: page => `Variable ist auf Seite "${page}" verortet`
};

// Terms follow the glossary of the studio (TRANSLATION.md in studio-lite) and the English texts of
// @iqb/ngx-coding-components, so that a codebook and the interface it comes from use the same words.
const EN: ToTextTexts = {
  varInfoType: {
    STRING: 'String/text',
    INTEGER: 'Integer',
    NUMBER: 'Number (floating point)',
    BOOLEAN: 'Yes/no',
    ATTACHMENT: 'File',
    JSON: 'Data in JSON format',
    NO_VALUE: 'No response value',
    CODED: 'Coded value'
  },
  varInfoFormat: {
    TEXT_SELECTION: 'Text selection',
    IMAGE: 'Image',
    CAPTURE_IMAGE: 'Photo',
    AUDIO: 'Audio recording',
    GGB_FILE: 'GeoGebra definition',
    GGB_VARIABLE: 'GeoGebra variable',
    NON_NEGATIVE: 'Non-negative',
    LATEX: 'Mathematical formula in LaTeX format',
    MATH_ML: 'Mathematical formula in HTML format with embedded MathML',
    MATH_TABLE: 'Table of numbers for written calculation (JSON)',
    MATH_TEXT_MIX: 'Text mixed with mathematical formulas',
    CHEM_ELEMENT_SYMBOLS: 'Chemical element symbols (separated by spaces)',
    CHEM_MOLECULE: 'Molecule with image (JSON)'
  },
  codeRule: {
    MATCH: 'Match (number/text) with',
    MATCH_REGEX: 'Match (regular expression) with',
    NUMERIC_MATCH: 'Match (numeric) with',
    NUMERIC_LESS_THAN: 'Value less than',
    NUMERIC_MORE_THAN: 'Value greater than',
    NUMERIC_MAX: 'Value is at most',
    NUMERIC_MIN: 'Value is at least',
    IS_EMPTY: 'Empty value',
    IS_NULL: 'Value is NULL',
    IS_TRUE: 'Value is TRUE',
    IS_FALSE: 'Value is FALSE'
  },
  codeLabel: {
    UNSET: '-',
    FULL_CREDIT: 'correct',
    PARTIAL_CREDIT: 'partially correct',
    NO_CREDIT: 'incorrect',
    TO_CHECK: 'to check',
    INTENDED_INCOMPLETE: 'intentionally incomplete',
    RESIDUAL: 'incorrect',
    RESIDUAL_AUTO: 'incorrect'
  },
  ruleSetPrefix: ruleSetNumber => `Rule set ${ruleSetNumber}: `,
  noRules: 'No rules defined.',
  allOtherResponses: 'All other responses.',
  intendedIncomplete: 'Coding is meant to be incomplete.',
  unknownRule: 'Unknown rule',
  unknownRuleProblem: method => `Problem: unknown rule '${method}'`,
  comparisonValueNotNumeric: 'COMPARISON VALUE NOT NUMERIC',
  comparisonValuesInvalid: 'COMPARISON VALUES INVALID',
  wrongParameterCount: 'WRONG NUMBER OF PARAMETERS',
  wrongParameterCountOrType: 'WRONG NUMBER OF PARAMETERS/WRONG TYPE',
  numericRange: (lower, upper) => `Value greater than '${lower}' and at most '${upper}'`,
  numericFullRange: (lower, upper) => `Value is at least '${lower}' and at most '${upper}'`,
  and: 'AND',
  or: 'OR',
  andLink: 'AND link',
  orLink: 'OR link',
  baseVariable: variableId => `Base variable '${variableId}'`,
  baseNoValue: variableId => `Base variable '${variableId}' without value`,
  manual: sources => `Manual coding of variables '${sources}'`,
  baseProcessing: {
    TAKE_DISPLAYED_AS_VALUE_CHANGED: 'displayed counts as changed',
    TAKE_EMPTY_AS_VALID: 'empty value is valid',
    TAKE_NOT_REACHED_AS_VALUE_CHANGED: 'not reached counts as changed'
  },
  copyOf: source => `Copy of variable '${source}'`,
  copyWithoutSource: 'Copy, but no source given',
  concatCodes: (sources, delimiter, sorted) => `Codes of variables '${sources}' concatenated ` +
    `with delimiter '${delimiter}'${sorted ? ' (sorted)' : ''}`,
  sumCodes: sources => `Codes of variables '${sources}' summed`,
  uniqueValues: sources => `Checks whether the values of variables '${sources}' are unique`,
  uniqueValuesProcessing: {
    REMOVE_ALL_SPACES: 'all spaces are removed',
    REMOVE_DISPENSABLE_SPACES: 'leading, trailing and double spaces are removed',
    TO_NUMBER: 'converted to a numeric value first',
    TO_LOWER_CASE: 'converted to lower case first'
  },
  solver: (sources, expression) => `Values of variables '${sources}' are combined by a mathematical ` +
    `expression (expression: ${expression})`,
  solverExpressionMissing: 'MISSING',
  sumScores: sources => `Scores of variables '${sources}' summed`,
  unknownSource: 'Unknown source',
  partialSources: {
    TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL: replacement => `displayed source responses as ${replacement}`,
    TAKE_EMPTY_AS_ZERO_IF_PARTIAL: replacement => `empty invalid source responses as ${replacement}`,
    TAKE_NOT_REACHED_AS_ZERO_IF_PARTIAL: replacement => `unreached source responses as ${replacement}`
  },
  partialCredit: descriptions => ` (if at least one partial response is coded regularly: ${descriptions})`,
  partialConcat: descriptions => ' (if at least one response has a regular or intentionally incomplete code: ' +
    `${descriptions})`,
  processing: {
    REPLAY_REQUIRED: 'For coding, the response must be shown with the unit (replay)',
    IGNORE_CASE: 'Upper/lower case is ignored',
    IGNORE_ALL_SPACES: 'All spaces are removed before coding',
    IGNORE_DISPENSABLE_SPACES: 'Unnecessary spaces are removed before coding',
    SORT_ARRAY: 'List values are sorted before coding',
    ATTACHMENT: 'Coding requires a separate file (image, audio)',
    CODER_TRAINING_REQUIRED: 'Increased coder training effort'
  },
  unknownProcessing: value => `?? unknown value for processing parameter '${value}'`,
  fragmenting: expression => 'An expression was set that extracts parts of the response before coding ' +
    `(fragmenting): '${expression}'`,
  unknownValue: value => `unknown "${value}"`,
  dataType: 'Data type',
  format: 'Format',
  multiple: 'list/multiple',
  nullable: '"null" value possible',
  valueTrue: 'Yes/true',
  valueFalse: 'No/false',
  possibleValues: values => `Possible values: ${values}`,
  valuePositionLabels: labels => `Labels of the value positions in the list: ${labels}`,
  valuesComplete: 'No values other than those listed are possible (closed format).',
  page: page => `Variable is located on page "${page}"`
};

/** The texts for a language ('de', 'en'); German for no or an unknown language. */
export const textsFor = (language?: string): ToTextTexts => (language === 'en' ? EN : DE);
