"use client";

import { Text } from "@mantine/core";
import { interpretActivityValue } from "../utils/activityInterpretation";

// "pKi 8.2, so what?" - a plain-language reading of a raw prediction number,
// shown right under wherever that number is displayed.
export default function ActivityInterpretation({
  columnName,
  value,
  task,
}: {
  columnName: string;
  value: number;
  task: "regression" | "classification";
}) {
  const text = interpretActivityValue(columnName, value, task);
  if (!text) return null;
  return (
    <Text size="xs" c="dimmed" mt={4} maw={480}>
      {text}
    </Text>
  );
}
