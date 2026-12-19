import React, {
  useContext,
  useMemo,
  useCallback,
  useState,
  useEffect,
  useRef,
} from 'react';
import {
  Image,
  Text,
  Badge,
  rem,
  Paper,
  Group,
  ScrollArea,
  Stack,
  Button,
  useMantineTheme,
  useMantineColorScheme,
  ActionIcon,
} from '@mantine/core';
import {
  IconChevronRight,
  IconChevronLeft,
  IconRefresh,
  IconArrowBarToLeft,
  IconTrash,
} from '@tabler/icons-react';
import TargetContext from '../../../context/TargetContext';
import TrashContext from '../../../context/TrashContext';

const BASE_CARD_WIDTH = 180;   // base size all cards share
// Tall enough for image + 2-line SMILES + semantic/match badges + the
// (up to 2-line) original-dataset-ID line on "whole" nodes - that ID line
// used to overflow past the card's border since the height didn't account
// for it (see overflow: hidden below as a backstop for any future growth).
const BASE_CARD_HEIGHT = 268;
const ACTIVE_WIDTH_FACTOR = 1.35; // how much wider a highlighted card is
const NODES_PER_COLUMN_PAGE = 20; // cap per column so a large scaffold set doesn't render unbounded

const ScaffoldNetworkTreeView = ({
  imageSize = 120,
  graph = null,
  reverse = true,
}) => {
  const { target, setTarget } = useContext(TargetContext);
  const { addTrash } = useContext(TrashContext);
  const theme = useMantineTheme();
  const { colorScheme } = useMantineColorScheme();

  const graphData = graph || target?.scaffold_network || { nodes: [], edges: [] };
  // Deleting a branch mutates the global scaffold network, so it's only
  // offered when this view is reading straight from context, not when it's
  // rendering a caller-supplied subgraph snapshot (e.g. a "neighbours" modal).
  const canDelete = !graph;

  /* -----------------------------
   * Scroll ref
   * ----------------------------- */
  const scrollViewportRef = useRef(null);

  const scrollToStart = () => {
    scrollViewportRef.current?.scrollTo({
      left: 0,
      behavior: 'smooth',
    });
  };

  const scrollToEnd = () => {
    if (!scrollViewportRef.current) return;
    scrollViewportRef.current.scrollTo({
      left: scrollViewportRef.current.scrollWidth,
      behavior: 'smooth',
    });
  };

  /* -----------------------------
   * Build graph indices
   * ----------------------------- */
  const { nodeMap, childrenOf, parentsOf, incomingEdgeTypes } = useMemo(() => {
    const nodeMap = {};
    const childrenOf = {};
    const parentsOf = {};
    const incomingEdgeTypes = {};

    graphData.nodes.forEach((n) => {
      nodeMap[n.id] = n;
      childrenOf[n.id] = [];
      parentsOf[n.id] = [];
      incomingEdgeTypes[n.id] = [];
    });

    graphData.edges.forEach((e) => {
      childrenOf[e.source]?.push(e.target);
      parentsOf[e.target]?.push(e.source);
      incomingEdgeTypes[e.target]?.push(e.label);
    });

    return { nodeMap, childrenOf, parentsOf, incomingEdgeTypes };
  }, [graphData]);

  /* -----------------------------
   * Semantic label
   * ----------------------------- */
  const nodeSemantic = useCallback(
    (nodeId) => {
      const edges = incomingEdgeTypes[nodeId] || [];
      if (!edges.length) return 'Root';

      const hasGeneric = edges.some((e) => e.startsWith('Generic'));
      const hasFragment = edges.includes('Fragment');

      if (hasGeneric && hasFragment) return 'Mixed';
      if (hasGeneric) return 'Generic';
      if (hasFragment) return 'Fragment';
      return 'Derived';
    },
    [incomingEdgeTypes]
  );

  /* -----------------------------
   * Entry nodes
   * ----------------------------- */
  const entryNodeIds = useMemo(() => {
    return graphData.nodes
      .filter((n) =>
        reverse
          ? (childrenOf[n.id] || []).length === 0
          : (parentsOf[n.id] || []).length === 0
      )
      .map((n) => n.id);
  }, [graphData, childrenOf, parentsOf, reverse]);

  /* -----------------------------
   * State
   * ----------------------------- */
  const [columns, setColumns] = useState([]);
  const [activePath, setActivePath] = useState([]);
  const [columnPages, setColumnPages] = useState<Record<number, number>>({});

  useEffect(() => {
    setColumns(entryNodeIds.length ? [entryNodeIds] : []);
    setActivePath([]);
    scrollToStart();
  }, [entryNodeIds]);

  // Whenever the set of columns changes (drilling in/resetting), the active
  // node in any given column always sorts back to the top of that column's
  // list, so any per-column page a viewer had scrolled to is no longer where
  // it was - resetting to page 1 everywhere keeps this simple and safe.
  useEffect(() => {
    setColumnPages({});
  }, [columns]);

  /* -----------------------------
   * Expand logic
   * ----------------------------- */
  const handleNodeClick = useCallback(
    (nodeId, columnIndex) => {
      const nextNodes = reverse
        ? parentsOf[nodeId] || []
        : childrenOf[nodeId] || [];

      if (!nextNodes.length) return;

      setColumns((prev) => {
        const next = prev.slice(0, columnIndex + 1);
        next[columnIndex + 1] = nextNodes;
        return [...next];
      });

      setActivePath((prev) =>
        prev.slice(0, columnIndex).concat(nodeId)
      );

      // Auto-scroll to the right
      setTimeout(() => scrollToEnd(), 50);
    },
    [childrenOf, parentsOf, reverse]
  );

  /* -----------------------------
   * Delete branch
   * ----------------------------- */
  const deleteBranch = useCallback(
    (nodeId) => {
      const node = nodeMap[nodeId];
      if (!node) return;

      // Walk the same direction the UI drills in, so "delete this branch"
      // removes exactly what a user would reach by clicking deeper from
      // this node - not the graph-edge direction, which is the opposite.
      const nextOf = reverse ? parentsOf : childrenOf;
      const toRemove = new Set([nodeId]);
      const queue = [nodeId];
      while (queue.length) {
        const current = queue.shift();
        for (const next of nextOf[current] || []) {
          if (!toRemove.has(next)) {
            toRemove.add(next);
            queue.push(next);
          }
        }
      }

      const label = node.smiles || nodeId;
      if (!window.confirm(`Delete "${label}" and its ${toRemove.size - 1} descendant node(s) from the scaffold network? You can undo this from the Recycle Bin.`)) {
        return;
      }

      // Captured before filtering, so the trash entry's restore() can put
      // exactly these nodes/edges back - not "everything currently in
      // toRemove", which would go stale if the graph changes before undo.
      const removedNodes = graphData.nodes.filter((n) => toRemove.has(n.id));
      const removedEdges = graphData.edges.filter((e) => toRemove.has(e.source) || toRemove.has(e.target));

      setTarget((prev) => ({
        ...prev,
        scaffold_network: {
          nodes: prev.scaffold_network.nodes.filter((n) => !toRemove.has(n.id)),
          edges: prev.scaffold_network.edges.filter(
            (e) => !toRemove.has(e.source) && !toRemove.has(e.target),
          ),
        },
      }));

      setColumns((prev) => {
        const idx = prev.findIndex((col) => col.includes(nodeId));
        if (idx === -1) return prev.map((col) => col.filter((id) => !toRemove.has(id)));
        const trimmed = prev.slice(0, idx + 1).map((col) => col.filter((id) => !toRemove.has(id)));
        return trimmed;
      });
      setActivePath((prev) => prev.filter((id) => !toRemove.has(id)));

      addTrash({
        label,
        kind: `Scaffold branch (${toRemove.size} node${toRemove.size === 1 ? "" : "s"})`,
        restore: () => {
          setTarget((prev) => {
            const existingNodeIds = new Set(prev.scaffold_network.nodes.map((n) => n.id));
            const existingEdgeIds = new Set(prev.scaffold_network.edges.map((e) => e.id));
            return {
              ...prev,
              scaffold_network: {
                nodes: [...prev.scaffold_network.nodes, ...removedNodes.filter((n) => !existingNodeIds.has(n.id))],
                edges: [...prev.scaffold_network.edges, ...removedEdges.filter((e) => !existingEdgeIds.has(e.id))],
              },
            };
          });
        },
      });
    },
    [nodeMap, parentsOf, childrenOf, reverse, setTarget, graphData, addTrash],
  );

  /* -----------------------------
   * Reset
   * ----------------------------- */
  const resetView = () => {
    setColumns(entryNodeIds.length ? [entryNodeIds] : []);
    setActivePath([]);
    scrollToStart();
  };

  /* -----------------------------
   * Node card
   * ----------------------------- */
  const NodeCard = ({ node, columnIndex }) => {
    const ref = useRef(null);

    const hasNext = reverse
      ? (parentsOf[node.id] || []).length > 0
      : (childrenOf[node.id] || []).length > 0;

    const isActive = activePath[columnIndex] === node.id;

    // If you want *all* step-1 cards to be “large” regardless of active:
    // const isStep1 = columnIndex === 0;
    // const isHighlighted = isActive || isStep1;
    const isHighlighted = isActive;

    useEffect(() => {
      if (isHighlighted && ref.current) {
        ref.current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }, [isHighlighted]);

    const width = isHighlighted
      ? rem(BASE_CARD_WIDTH * ACTIVE_WIDTH_FACTOR)
      : rem(BASE_CARD_WIDTH);
    const height = rem(BASE_CARD_HEIGHT);

    return (
      <Paper
        ref={ref}
        withBorder
        p="xs"
        radius="md"
        style={{
          cursor: hasNext ? 'pointer' : 'default',
          width,
          minWidth: width,
          height,
          boxSizing: 'border-box',
          overflow: 'hidden',
          borderColor: isHighlighted
            ? theme.colors[theme.primaryColor][6]
            : undefined,
          background:
            isHighlighted && colorScheme === 'dark'
              ? theme.colors.dark[6]
              : isHighlighted
                ? theme.colors.blue[0]
                : undefined,
          transform: isHighlighted ? 'scale(1.02)' : 'scale(1)',
          transition: 'all 150ms ease',
        }}
        onClick={() => hasNext && handleNodeClick(node.id, columnIndex)}
      >
        <Group justify="space-between" align="flex-start">
          <Image
            src={node.image}
            width={imageSize * 0.5}
            height={imageSize * 0.5}
            fit="contain"
          />
          <Group gap={4}>
            {canDelete && (
              <ActionIcon
                size="sm"
                variant="subtle"
                color="red"
                title="Delete this branch"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteBranch(node.id);
                }}
              >
                <IconTrash size={14} />
              </ActionIcon>
            )}
            {hasNext && <IconChevronRight size={16} />}
          </Group>
        </Group>

        <Stack gap={4} mt="xs">
          <Text size="xs" lineClamp={2}>
            {node.smiles}
          </Text>
          <Stack gap={4} mt="xs">
            <Badge size="xs" variant="light">
              {nodeSemantic(node.id)}
            </Badge>
            {node.molCounts !== undefined && (
              <Badge size="xs" variant="light">
                # Match {node.molCounts}
              </Badge>
            )}
            {node.originalIds && node.originalIds.length > 0 && (
              <Text size="xs" c="dimmed" lineClamp={2} title={node.originalIds.join(', ')}>
                ID: {node.originalIds.slice(0, 3).join(', ')}
                {node.originalIds.length > 3 ? ` +${node.originalIds.length - 3} more` : ''}
              </Text>
            )}
          </Stack>
        </Stack>
      </Paper>
    );
  };

  /* -----------------------------
   * Render
   * ----------------------------- */
  return (
    <>
      <Group justify="space-between" mb="xs">
        <Group gap="xs">
          {/* Scroll left */}
          <ActionIcon
            variant="light"
            onClick={() =>
              scrollViewportRef.current?.scrollBy({ left: -200, behavior: 'smooth' })
            }
            title="Scroll left"
          >
            <IconArrowBarToLeft size={16} />
          </ActionIcon>

          {/* Scroll right */}
          <ActionIcon
            variant="light"
            onClick={() =>
              scrollViewportRef.current?.scrollBy({ left: 200, behavior: 'smooth' })
            }
            title="Scroll right"
          >
            <IconChevronRight size={16} />
          </ActionIcon>

          <Text size="xs" c="dimmed">
            Cores → Leaves
          </Text>
        </Group>

        <Button
          size="xs"
          variant="light"
          leftSection={<IconRefresh size={14} />}
          onClick={resetView}
        >
          Reset
        </Button>
      </Group>

      <ScrollArea
        viewportRef={scrollViewportRef}
        type="scroll"
        scrollHideDelay={0}
        offsetScrollbars
        style={{ overflowX: 'auto', whiteSpace: 'nowrap' }}
      >
        <Group align="flex-start" wrap="nowrap" gap="sm" px="sm">
          {columns.map((nodeIds, columnIndex) => {
            const activeId = activePath[columnIndex];
            const sortedByMolCounts = [...nodeIds].sort((a, b) => {
              const ma = nodeMap[a]?.molCounts ?? -Infinity;
              const mb = nodeMap[b]?.molCounts ?? -Infinity;
              return mb - ma; // descending (highest first)
            });

            const ordered = activeId
              ? [activeId, ...sortedByMolCounts.filter((id) => id !== activeId)]
              : sortedByMolCounts;

            const totalPages = Math.max(1, Math.ceil(ordered.length / NODES_PER_COLUMN_PAGE));
            const currentPage = Math.min(columnPages[columnIndex] ?? 1, totalPages);
            const pageStart = (currentPage - 1) * NODES_PER_COLUMN_PAGE;
            const pageItems = ordered.slice(pageStart, pageStart + NODES_PER_COLUMN_PAGE);

            const goToPage = (p: number) =>
              setColumnPages((prev) => ({ ...prev, [columnIndex]: p }));

            return (
              <Stack key={columnIndex} gap="xs">
                {pageItems.map((id) => (
                  <NodeCard
                    key={id}
                    node={nodeMap[id]}
                    columnIndex={columnIndex}
                  />
                ))}

                {totalPages > 1 && (
                  <Group justify="space-between" gap={4} wrap="nowrap" style={{ width: BASE_CARD_WIDTH }}>
                    <ActionIcon
                      size="sm"
                      variant="light"
                      disabled={currentPage <= 1}
                      onClick={() => goToPage(currentPage - 1)}
                      title="Previous"
                    >
                      <IconChevronLeft size={14} />
                    </ActionIcon>
                    <Text size="xs" c="dimmed">
                      {currentPage}/{totalPages} ({ordered.length})
                    </Text>
                    <ActionIcon
                      size="sm"
                      variant="light"
                      disabled={currentPage >= totalPages}
                      onClick={() => goToPage(currentPage + 1)}
                      title="Next"
                    >
                      <IconChevronRight size={14} />
                    </ActionIcon>
                  </Group>
                )}
              </Stack>
            );
          })}
        </Group>
      </ScrollArea>
    </>
  );
};

export default ScaffoldNetworkTreeView;
