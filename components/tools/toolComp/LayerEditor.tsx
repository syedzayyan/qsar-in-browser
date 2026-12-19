import { useState } from "react";
import { ActionIcon, Button, Group, NumberInput, Paper, Stack, Text } from "@mantine/core";
import { IconGripVertical, IconPlus, IconTrash } from "@tabler/icons-react";
import GlossaryTip from "../../ui-comps/GlossaryTip";

type LayerEditorProps = {
  label: string;
  tooltip: React.ReactNode;
  layers: number[];
  onChange: (layers: number[]) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  minLayers?: number; // smallest list size allowed - can't delete below this
  defaultWidth?: number; // width given to a freshly-added layer
  emptyHint?: string; // shown when layers.length === 0 and minLayers === 0
};

// A drag-to-reorder list of "one number per layer" cards - used for both
// the graph-conv stack and the readout FFN on the GNN page. Order matters
// (each layer's width feeds into the next), so this is a real drag-and-drop
// list, not just a set of independent fields; up/down buttons are kept
// alongside the drag handle since dragging with a mouse isn't available to
// everyone (keyboard/touch users in particular).
export default function LayerEditor({
  label,
  tooltip,
  layers,
  onChange,
  disabled = false,
  min = 1,
  max = 2048,
  minLayers = 1,
  defaultWidth = 64,
  emptyHint,
}: LayerEditorProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= layers.length) return;
    const next = [...layers];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  }

  function setWidth(index: number, width: number) {
    const next = [...layers];
    next[index] = width;
    onChange(next);
  }

  function addLayer() {
    onChange([...layers, layers.at(-1) ?? defaultWidth]);
  }

  function removeLayer(index: number) {
    if (layers.length <= minLayers) return;
    onChange(layers.filter((_, i) => i !== index));
  }

  return (
    <div>
      <Group gap={4} wrap="nowrap" mb="xs">
        <Text size="sm" fw={500}>{label}</Text>
        <GlossaryTip>{tooltip}</GlossaryTip>
      </Group>

      {layers.length === 0 && emptyHint && (
        <Text size="xs" c="dimmed" mb="xs">{emptyHint}</Text>
      )}

      <Stack gap={6}>
        {layers.map((width, i) => (
          <Paper
            key={i}
            withBorder
            p="xs"
            radius="md"
            draggable={!disabled}
            onDragStart={() => setDragIndex(i)}
            onDragOver={(e) => {
              e.preventDefault();
              if (i !== overIndex) setOverIndex(i);
            }}
            onDragLeave={() => setOverIndex((cur) => (cur === i ? null : cur))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null) move(dragIndex, i);
              setDragIndex(null);
              setOverIndex(null);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            style={{
              cursor: disabled ? "default" : "grab",
              borderColor: overIndex === i ? "var(--mantine-color-blue-5)" : undefined,
              opacity: dragIndex === i ? 0.5 : 1,
            }}
          >
            <Group wrap="nowrap" gap="xs">
              <IconGripVertical size={16} style={{ opacity: disabled ? 0.3 : 0.6, flexShrink: 0 }} />
              <Text size="xs" c="dimmed" w={20} ta="center" style={{ flexShrink: 0 }}>{i + 1}</Text>
              <NumberInput
                value={width}
                min={min}
                max={max}
                onChange={(v) => setWidth(i, Number(v))}
                disabled={disabled}
                style={{ flex: 1 }}
                size="sm"
              />
              <Group gap={2} wrap="nowrap" style={{ flexShrink: 0 }}>
                <ActionIcon variant="subtle" size="sm" disabled={disabled || i === 0} onClick={() => move(i, i - 1)} title="Move up">
                  ↑
                </ActionIcon>
                <ActionIcon variant="subtle" size="sm" disabled={disabled || i === layers.length - 1} onClick={() => move(i, i + 1)} title="Move down">
                  ↓
                </ActionIcon>
                <ActionIcon
                  variant="subtle"
                  color="red"
                  size="sm"
                  disabled={disabled || layers.length <= minLayers}
                  onClick={() => removeLayer(i)}
                  title="Remove this layer"
                >
                  <IconTrash size={14} />
                </ActionIcon>
              </Group>
            </Group>
          </Paper>
        ))}
      </Stack>

      <Button
        mt="xs"
        size="xs"
        variant="light"
        leftSection={<IconPlus size={14} />}
        onClick={addLayer}
        disabled={disabled}
      >
        Add layer
      </Button>
    </div>
  );
}
