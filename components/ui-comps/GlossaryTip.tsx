"use client";

import { Tooltip } from "@mantine/core";
import { IconHelpCircle } from "@tabler/icons-react";
import { ReactNode } from "react";

// A small "?" icon that reveals a plain-language explanation on hover/tap -
// for jargon (encoder, epoch, learning rate, ...) next to a control's label,
// so the label itself can stay short instead of a wall of always-visible
// text. Usage: <Group gap={4}>Hidden dim <GlossaryTip>...</GlossaryTip></Group>
export default function GlossaryTip({ children }: { children: ReactNode }) {
  return (
    <Tooltip label={children} multiline w={280} withArrow events={{ hover: true, focus: true, touch: true }}>
      <IconHelpCircle
        size={14}
        style={{ verticalAlign: "middle", marginLeft: 4, cursor: "help", opacity: 0.7 }}
        aria-label="What does this mean?"
      />
    </Tooltip>
  );
}
