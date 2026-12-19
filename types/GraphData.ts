// types/GraphData.ts
export interface GraphNode {
  id: string;
  smiles: string;
  molCounts: number;
  nodeType: "whole" | "fragment";
  image?: string;
  // Original database/dataset IDs of the input molecules that canonicalize
  // to this node's SMILES. Only populated on "whole" nodes.
  originalIds?: (string | number)[];
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  color: string;
}

export interface ScaffoldGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
