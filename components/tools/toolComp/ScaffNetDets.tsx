import React, { useState, useEffect, useContext } from "react";
import TagComponent from "../../ui-comps/Tags";
import ScaffoldNetworkWholeGraph from "./ScaffoldNetworkWholeGraph";
import { useDisclosure } from "@mantine/hooks";
import { Button, Card, Grid, Group, Modal } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { ScaffoldGraph } from "../../../types/GraphData";
import TargetContext from "../../../context/TargetContext";
import TrashContext from "../../../context/TrashContext";

const GraphComponent: React.FC<any> = () => {
    const [opened, { open, close }] = useDisclosure(false);
    const { target, setTarget } = useContext(TargetContext);
    const { addTrash } = useContext(TrashContext);

    // Deletes nodeId and everything reachable from it via outgoing edges
    // (i.e. its more-abstracted descendant scaffolds), plus the edges that
    // touch any removed node.
    function deleteBranch(nodeId: string, label: string) {
        const childrenOf: Record<string, string[]> = {};
        target.scaffold_network.edges.forEach((e) => {
            (childrenOf[e.source] ||= []).push(e.target);
        });

        const toRemove = new Set([nodeId]);
        const queue = [nodeId];
        while (queue.length) {
            const current = queue.shift()!;
            for (const next of childrenOf[current] || []) {
                if (!toRemove.has(next)) {
                    toRemove.add(next);
                    queue.push(next);
                }
            }
        }

        if (!window.confirm(`Delete "${label}" and its ${toRemove.size - 1} descendant node(s) from the scaffold network? You can undo this from the Recycle Bin.`)) {
            return;
        }

        const removedNodes = target.scaffold_network.nodes.filter((n: any) => toRemove.has(n.id));
        const removedEdges = target.scaffold_network.edges.filter((e: any) => toRemove.has(e.source) || toRemove.has(e.target));

        setTarget(prev => ({
            ...prev,
            scaffold_network: {
                nodes: prev.scaffold_network.nodes.filter((n: any) => !toRemove.has(n.id)),
                edges: prev.scaffold_network.edges.filter((e: any) => !toRemove.has(e.source) && !toRemove.has(e.target)),
            },
        }));

        addTrash({
            label,
            kind: `Scaffold branch (${toRemove.size} node${toRemove.size === 1 ? "" : "s"})`,
            restore: () => {
                setTarget(prev => {
                    const existingNodeIds = new Set(prev.scaffold_network.nodes.map((n: any) => n.id));
                    const existingEdgeIds = new Set(prev.scaffold_network.edges.map((e: any) => e.id));
                    return {
                        ...prev,
                        scaffold_network: {
                            nodes: [...prev.scaffold_network.nodes, ...removedNodes.filter((n: any) => !existingNodeIds.has(n.id))],
                            edges: [...prev.scaffold_network.edges, ...removedEdges.filter((e: any) => !existingEdgeIds.has(e.id))],
                        },
                    };
                });
            },
        });
    }

    // Function to get nodes connected to a specific label in the graph
    function getNodesConnectedToLabel(graph: ScaffoldGraph, label: string) {
        return graph.edges
            .filter(e => e.label === label)
            .map(e => parseInt(e.source));
    }

    // Update the display nodes array based on selected tags
    function updateFilterFragments(tags: string) {
        if (tags !== 'All') {
            const nodesConnectedToConnectionLabel = getNodesConnectedToLabel(target.scaffold_network, tags);
            const newDisplayArray = nodesConnectedToConnectionLabel.map(index => nodesArray[index]);
            setDisplayNodesArray(newDisplayArray);
        } else {
            setDisplayNodesArray(nodesArray);
        }
    }

    // State declarations
    const [currentPage, setCurrentPage] = useState(1);
    const [nodesArray, setNodesArray] = useState<{ node: any, smiles: string, size: number, img: string, originalIds?: (string | number)[] }[]>([]);
    const [displayNodesArray, setDisplayNodesArray] = useState<{ node: any, smiles: string, size: number, img: string, originalIds?: (string | number)[] }[]>([]);

    // Effect to update nodesArray and displayNodesArray when graph changes
    useEffect(() => {
        const tempNodesArray = target.scaffold_network.nodes.map(node => ({
            node: node.id,
            smiles: node.smiles,
            size: node.molCounts,
            img: node.image,
            originalIds: node.originalIds,
        }));
        tempNodesArray.sort((a, b) => b.size - a.size);
        setNodesArray(tempNodesArray);
        setDisplayNodesArray(tempNodesArray);
    }, [target.scaffold_network]);

    // Constants for pagination
    const nodesPerPage = 12; // Adjust as needed
    const totalPages = Math.ceil(displayNodesArray.length / nodesPerPage);

    // Function to get displayed page numbers
    const getDisplayedPages = () => {
        const range = 2; // Adjust as needed
        const displayedPages: number[] = [];
        let start = Math.max(1, currentPage - range);
        let end = Math.min(currentPage + range, totalPages);

        if (currentPage - start < range) {
            end = Math.min(end + range - (currentPage - start), totalPages);
        }

        if (end - currentPage < range) {
            start = Math.max(1, start - (range - (end - currentPage)));
        }

        for (let i = start; i <= end; i++) {
            displayedPages.push(i);
        }

        return displayedPages;
    };

    // Function to handle page change
    const handlePageChange = (pageNumber: number) => {
        setCurrentPage(pageNumber);
    };

    const [subGraph, setGraph] = useState<any>();
    function getSubgraph(graph: ScaffoldGraph, nodeIds: string[]): ScaffoldGraph {
        const nodeIdSet = new Set(nodeIds);
        return {
            nodes: graph.nodes.filter(n => nodeIdSet.has(n.id)),
            edges: graph.edges.filter(e => nodeIdSet.has(e.source) && nodeIdSet.has(e.target)),
        };
    }
    // In filterNodes function:
    function filterNodes(nodeEnquired: string, attr, depthSet: number) {
        // Get neighbors (nodes connected to this node)
        const connectedNodeIds = new Set([nodeEnquired]);
        target.scaffold_network.edges.forEach(edge => {
            if (edge.source === nodeEnquired) connectedNodeIds.add(edge.target);
            if (edge.target === nodeEnquired) connectedNodeIds.add(edge.source);
        });

        const filteredGraph = getSubgraph(target.scaffold_network, Array.from(connectedNodeIds));
        setGraph(filteredGraph);
        open();
    }

    return (
        <div>
            {/* Component for filtering tags */}
            <TagComponent tags={['All', 'Fragment', 'Generic', 'GenericBond', 'RemoveAttachment', 'Initialize']} onClick={(tags) => { updateFilterFragments(tags) }}></TagComponent>

            {/* Container for displaying cards */}
            <Grid>
                {displayNodesArray
                    .slice((currentPage - 1) * nodesPerPage, currentPage * nodesPerPage)
                    .map(({ node, smiles, size, img, originalIds }) => (
                        <Grid.Col span={4}>
                            <Card key={node} shadow="sm" padding="lg" radius="md" withBorder>
                                <p>Node ID: {node}</p>
                                <img src={img} alt={smiles} />
                                <p>Scaffold Matches: {size}</p>
                                {originalIds && originalIds.length > 0 && (
                                    <p title={originalIds.join(', ')}>
                                        Dataset ID{originalIds.length > 1 ? 's' : ''}: {originalIds.slice(0, 3).join(', ')}
                                        {originalIds.length > 3 ? ` +${originalIds.length - 3} more` : ''}
                                    </p>
                                )}
                                <Group gap="xs" mt="xs">
                                    <Button onClick={() => filterNodes(node, "attr", 3)}>Neighbour Nodes</Button>
                                    <Button color="red" variant="light" leftSection={<IconTrash size={14} />} onClick={() => deleteBranch(node, smiles)}>
                                        Delete Branch
                                    </Button>
                                </Group>
                            </Card>
                        </Grid.Col>
                    ))}
            </Grid>

            <Modal opened={opened} onClose={close} size="75rem">
                <div>
                    <h2>Neighbouring Nodes</h2>
                    {opened &&
                        <ScaffoldNetworkWholeGraph graph={subGraph} imageSize={300} height={500} />
                    }
                </div>
            </Modal>

            <br />
            <Group>
                <Button className={`tableButton ${currentPage === 1 ? "activeButton" : "inactiveButton"}`} disabled={currentPage === 1} onClick={() => handlePageChange(1)}>
                    First Page
                </Button>
                {getDisplayedPages().map((pageNumber) => (
                    <Button
                        className={`tableButton ${currentPage === pageNumber ? "activeButton" : "inactiveButton"}`}
                        key={pageNumber}
                        onClick={() => handlePageChange(pageNumber)}
                        disabled={pageNumber === currentPage}
                    >
                        {pageNumber}
                    </Button>
                ))}
                <Button
                    className={`tableButton ${currentPage === totalPages ? "activeButton" : "inactiveButton"}`}
                    disabled={currentPage === totalPages}
                    onClick={() => handlePageChange(totalPages)}
                >
                    Last Page
                </Button>
            </Group>
        </div>
    );
};

export default GraphComponent;
