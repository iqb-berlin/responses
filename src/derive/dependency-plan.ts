import { Response } from '@iqbspecs/response/response.interface.js';
import { VariableCodingData } from '@iqbspecs/coding-scheme';
import { CODING_SCHEME_STATUS } from '../constants.js';
import type { DependencyGraph, VariableGraphNode } from '../graph/dependency-tree.js';

export type DependencyPlan = {
  varDependencies: VariableGraphNode[];
  globalDeriveError: boolean;
  unresolved?: ReadonlySet<string>;
};

export function buildDependencyPlan(
  variableCodings: VariableCodingData[],
  buildGraph: (codings: VariableCodingData[]) => VariableGraphNode[] | DependencyGraph,
  options?: { onError?: (error: unknown) => void }
): DependencyPlan {
  let result: DependencyGraph;
  try {
    // Existing callers can supply a builder returning just the ordered nodes.
    const built = buildGraph(variableCodings);
    result = Array.isArray(built) ? { graph: built } : built;
  } catch (error) {
    options?.onError?.(error);
    return { varDependencies: [], globalDeriveError: true };
  }
  const plan: DependencyPlan = { varDependencies: result.graph, globalDeriveError: false };
  if (result.error) {
    options?.onError?.(result.error);
    const resolved = new Set(result.graph.map(node => node.id));
    plan.unresolved = new Set(variableCodings
      .filter(c => c.sourceType !== 'BASE_NO_VALUE' && !resolved.has(c.id))
      .map(c => c.id));
  }
  return plan;
}

export function ensureResponsesExist(
  responses: Response[],
  variableCodings: VariableCodingData[],
  plan: DependencyPlan
): { responses: Response[]; plan: DependencyPlan } {
  const updatedPlan: DependencyPlan = {
    ...plan,
    varDependencies: [...plan.varDependencies]
  };
  const updatedResponses = responses.map(response => {
    if (!plan.unresolved?.has(response.id) ||
        !['UNSET', 'DERIVE_PENDING', 'DERIVE_ERROR', 'CODING_INCOMPLETE', 'VALUE_CHANGED'].includes(response.status)) {
      return response;
    }
    const blocked = { ...response, value: null, status: CODING_SCHEME_STATUS.DERIVE_ERROR };
    delete blocked.code;
    delete blocked.score;
    return blocked;
  });

  variableCodings.forEach(coding => {
    if (updatedPlan.globalDeriveError && coding.sourceType === 'BASE') {
      updatedPlan.varDependencies.push({
        id: coding.id,
        level: 0,
        sources: [],
        page: coding.page || ''
      });
    }

    if (updatedResponses.some(response => response.id === coding.id)) {
      return;
    }

    if (coding.sourceType !== 'BASE_NO_VALUE') {
      const blocked = coding.sourceType !== 'BASE' &&
        (updatedPlan.globalDeriveError || updatedPlan.unresolved?.has(coding.id));
      updatedResponses.push({
        id: coding.id,
        value: null,
        status: blocked ? CODING_SCHEME_STATUS.DERIVE_ERROR : CODING_SCHEME_STATUS.UNSET
      });
    }
  });

  return { responses: updatedResponses, plan: updatedPlan };
}

export function executeDependencyPlan(
  responses: Response[],
  variableCodings: VariableCodingData[],
  plan: DependencyPlan,
  applyDerivationsAndCoding: (
    responses: Response[],
    variableCodings: VariableCodingData[],
    varDependencies: VariableGraphNode[],
    options?: { onError?: (error: unknown) => void }
  ) => void,
  options?: { onError?: (error: unknown) => void }
): Response[] {
  const updatedResponses = [...responses];
  applyDerivationsAndCoding(
    updatedResponses,
    variableCodings,
    plan.varDependencies,
    options
  );
  return updatedResponses;
}
