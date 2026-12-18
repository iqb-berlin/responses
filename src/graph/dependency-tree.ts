import { VariableCodingData } from '@iqbspecs/coding-scheme';

export interface VariableGraphNode {
  id: string;
  level: number;
  sources: string[];
  page: string;
}

const resolveCommonPage = (
  currentPage: string | null,
  newPage: string
): string | null => {
  if (currentPage === null) {
    return newPage;
  }
  return currentPage === newPage ? currentPage : '';
};

export interface DependencyGraph {
  graph: VariableGraphNode[];
  error?: Error;
}

export const buildDependencyGraph = (
  variableCodings: VariableCodingData[]
): DependencyGraph => {
  const graph: VariableGraphNode[] = variableCodings
    .filter(c => c.sourceType === 'BASE')
    .map(c => ({
      id: c.id,
      level: 0,
      sources: [],
      page: c.page || ''
    }));

  const baseNoValueCount = variableCodings.filter(
    c => c.sourceType === 'BASE_NO_VALUE'
  ).length;
  const maxGraphLength = variableCodings.length - baseNoValueCount;

  let dependenciesResolved = true;
  while (dependenciesResolved && graph.length < maxGraphLength) {
    dependenciesResolved = false;

    const processVariableCoding = (vc: VariableCodingData): boolean => {
      const existingNode = graph.find(node => node.id === vc.id);

      if (vc.sourceType !== 'BASE_NO_VALUE' && !existingNode) {
        const deriveSources = vc.deriveSources;
        if (!deriveSources?.length) return false;
        let maxLevel = 0;
        let commonPage: string | null = null;

        const allSourcesResolved = deriveSources.every(sourceId => {
          const sourceNode = graph.find(node => node.id === sourceId);
          if (sourceNode) {
            maxLevel = Math.max(maxLevel, sourceNode.level);
            commonPage = resolveCommonPage(commonPage, sourceNode.page);
            return true;
          }
          return false;
        });

        if (allSourcesResolved) {
          graph.push({
            id: vc.id,
            level: maxLevel + 1,
            sources: [...deriveSources],
            page: commonPage || ''
          });
          return true;
        }
      }
      return false;
    };

    let anyDependenciesResolved = false;
    variableCodings.forEach(vc => {
      if (processVariableCoding(vc)) {
        anyDependenciesResolved = true;
      }
    });
    dependenciesResolved = anyDependenciesResolved;
  }

  if (dependenciesResolved) return { graph };

  // At the fixed point, the graph contains exactly the resolvable branches.
  const byId = new Map(variableCodings.map(c => [c.id, c]));
  if (byId.size !== variableCodings.length) throw new TypeError('Duplicate variable IDs');
  const derived = variableCodings.filter(c => c.sourceType !== 'BASE' && c.sourceType !== 'BASE_NO_VALUE');
  let error: Error;
  if (derived.some(c => !c.deriveSources?.length || c.deriveSources.some(id => !byId.has(id)))) {
    error = new TypeError('Missing source in the coding scheme');
  } else if (derived.some(c => c.deriveSources?.some(id => byId.get(id)?.sourceType === 'BASE_NO_VALUE'))) {
    error = new TypeError('Source without a value in the coding scheme');
  } else {
    error = new Error('Circular dependency detected in the coding scheme');
  }
  return { graph, error };
};

export const getVariableDependencyTree = (variableCodings: VariableCodingData[]): VariableGraphNode[] => {
  const { graph, error } = buildDependencyGraph(variableCodings);
  if (error) throw error;
  return graph;
};
