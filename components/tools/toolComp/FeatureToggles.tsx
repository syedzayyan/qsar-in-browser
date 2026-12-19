import { Checkbox, Group, SimpleGrid, Text } from "@mantine/core";
import GlossaryTip from "../../ui-comps/GlossaryTip";

export type FeatureConfig = {
  atomicNum: boolean;
  degree: boolean;
  formalCharge: boolean;
  chiralTag: boolean;
  numHs: boolean;
  hybridization: boolean;
  aromatic: boolean;
  mass: boolean;
  bondType: boolean;
  conjugated: boolean;
  inRing: boolean;
  stereo: boolean;
};

export const ALL_FEATURES_ON: FeatureConfig = {
  atomicNum: true,
  degree: true,
  formalCharge: true,
  chiralTag: true,
  numHs: true,
  hybridization: true,
  aromatic: true,
  mass: true,
  bondType: true,
  conjugated: true,
  inRing: true,
  stereo: true,
};

const ATOM_ITEMS: { key: keyof FeatureConfig; label: string; hint: string }[] = [
  { key: "atomicNum", label: "Which element", hint: "Is this atom carbon, oxygen, nitrogen...? Almost always worth keeping on - this is the most basic fact about an atom." },
  { key: "degree", label: "How many neighbors", hint: "How many other atoms this one is directly bonded to." },
  { key: "formalCharge", label: "Electric charge", hint: "Whether the atom is carrying a + or - charge (most atoms are neutral, charge 0)." },
  { key: "chiralTag", label: "3D handedness", hint: "Whether the atom is a \"left-handed\" or \"right-handed\" 3D arrangement (chirality) - matters for how a molecule fits into a binding pocket." },
  { key: "numHs", label: "Attached hydrogens", hint: "How many hydrogen atoms are stuck to this one (hydrogens usually aren't drawn explicitly, so this fills in what's implied)." },
  { key: "hybridization", label: "Bonding shape", hint: "The atom's geometry - roughly, whether its bonds point out flat, in a pyramid, etc. (SP, SP2, SP3...)." },
  { key: "aromatic", label: "Aromatic ring membership", hint: "Whether the atom is part of a flat, especially stable ring system like benzene." },
  { key: "mass", label: "Atomic mass", hint: "How heavy the atom is. Rarely changes anything since it's implied by which element it is." },
];

const BOND_ITEMS: { key: keyof FeatureConfig; label: string; hint: string }[] = [
  { key: "bondType", label: "Bond type", hint: "Single, double, triple, or aromatic - how strongly two atoms are connected. Usually worth keeping on." },
  { key: "conjugated", label: "Conjugated", hint: "Whether this bond is part of a chain of alternating single/double bonds - affects how electrons can move around." },
  { key: "inRing", label: "In a ring", hint: "Whether this bond is part of a ring (like the ring in benzene or cyclohexane) rather than a straight chain." },
  { key: "stereo", label: "3D shape (cis/trans)", hint: "For double bonds especially - whether the atoms on each side point the same way or opposite ways." },
];

type FeatureTogglesProps = {
  value: FeatureConfig;
  onChange: (value: FeatureConfig) => void;
  disabled?: boolean;
};

// What information about each atom/bond the model actually gets to see -
// see the GNN page's "from scratch" architecture section. Turning
// everything off but "Which element" still trains a real (if weaker)
// model; this is for experimenting with what actually matters for your
// dataset, not something you need to touch to get a working model.
export default function FeatureToggles({ value, onChange, disabled = false }: FeatureTogglesProps) {
  function toggle(key: keyof FeatureConfig) {
    onChange({ ...value, [key]: !value[key] });
  }

  return (
    <div>
      <Text size="sm" c="dimmed" mb="sm">
        What the model is told about each atom and bond before it starts learning. More on = more information,
        but also a bigger model that needs more example molecules. Unsure? Leave everything on.
      </Text>

      <Text size="xs" fw={600} mb={4}>About each atom</Text>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs" mb="sm">
        {ATOM_ITEMS.map((item) => (
          <Group key={item.key} gap={4} wrap="nowrap">
            <Checkbox
              size="sm"
              label={item.label}
              checked={value[item.key]}
              onChange={() => toggle(item.key)}
              disabled={disabled}
            />
            <GlossaryTip>{item.hint}</GlossaryTip>
          </Group>
        ))}
      </SimpleGrid>

      <Text size="xs" fw={600} mb={4}>About each bond</Text>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        {BOND_ITEMS.map((item) => (
          <Group key={item.key} gap={4} wrap="nowrap">
            <Checkbox
              size="sm"
              label={item.label}
              checked={value[item.key]}
              onChange={() => toggle(item.key)}
              disabled={disabled}
            />
            <GlossaryTip>{item.hint}</GlossaryTip>
          </Group>
        ))}
      </SimpleGrid>
    </div>
  );
}
