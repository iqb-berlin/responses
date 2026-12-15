import { VariableCodingData } from '@iqbspecs/coding-scheme';
import { CodingAsText, CodingToTextMode } from '../coding-interfaces.js';
import { ToTextFactory } from './to-text-factory.js';

export abstract class CodingSchemeTextFactory {
  /**
   * Describes every variable of a coding scheme: its source, its processing and its codes.
   * @param mode 'SIMPLE' for the codebook, 'EXTENDED' for a detailed listing.
   * @param language 'de' or 'en'; German for none or an unknown one.
   */
  static asText(
    variableCodings: VariableCodingData[],
    mode: CodingToTextMode = 'EXTENDED',
    language?: string
  ): CodingAsText[] {
    return variableCodings.map(coding => {
      const mappedSources = (coding.deriveSources ?? []).map(
        source => variableCodings.find(vc => vc.alias === source)?.alias || source
      );

      return {
        id: coding.alias || coding.id,
        label: coding.label || '',
        source: ToTextFactory.sourceAsText(
          coding.alias || coding.id,
          coding.sourceType,
          mappedSources,
          coding.sourceParameters,
          language
        ),
        processing: ToTextFactory.processingAsText(
          coding.processing || [],
          coding.fragmenting,
          language
        ),
        hasManualInstruction: Boolean(coding.manualInstruction),
        codes: (coding.codes || []).map(code => ToTextFactory.codeAsText(code, mode, language)
        )
      };
    });
  }
}
