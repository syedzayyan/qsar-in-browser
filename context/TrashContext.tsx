import { createContext, useState, ReactNode, useCallback, useRef } from "react";

// A session-local recycle bin: delete actions elsewhere in the app (scaffold
// network branches, MMA series, ...) push an entry here instead of just
// discarding what they removed. Each entry carries its own `restore`
// closure - captured at delete time, with whatever data it needs to put
// itself back - so this context stays generic over what's actually being
// deleted, rather than needing to know how to reconstruct every data shape
// (a scaffold subgraph vs. an MMA core's rows) itself.
export type TrashEntry = {
  id: string;
  label: string;
  kind: string; // short human label for what was deleted, e.g. "Scaffold branch"
  deletedAt: number;
  restore: () => void;
};

// Caps memory/UI growth over a long session - restoring or emptying is
// always available, but very old, un-acted-on deletions age out rather
// than accumulating forever.
const MAX_TRASH_ENTRIES = 50;

interface TrashContextProps {
  trash: TrashEntry[];
  addTrash: (entry: Omit<TrashEntry, "id" | "deletedAt">) => void;
  restoreTrash: (id: string) => void;
  removeTrash: (id: string) => void;
  clearTrash: () => void;
}

const TrashContext = createContext<TrashContextProps>({
  trash: [],
  addTrash: () => {},
  restoreTrash: () => {},
  removeTrash: () => {},
  clearTrash: () => {},
});

export function TrashProvider({ children }: { children: ReactNode }) {
  const [trash, setTrash] = useState<TrashEntry[]>([]);

  const addTrash = useCallback((entry: Omit<TrashEntry, "id" | "deletedAt">) => {
    const full: TrashEntry = {
      ...entry,
      id: `trash_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      deletedAt: Date.now(),
    };
    setTrash((prev) => [full, ...prev].slice(0, MAX_TRASH_ENTRIES));
  }, []);

  // The `restore` closures call setState on *other* providers (TargetProvider,
  // LigandProvider, ...). A state updater passed to setTrash runs during
  // React's render phase, so calling restore() in there meant updating another
  // component while rendering this one - React's "Cannot update a component
  // while rendering a different component" warning, and an unreliable restore.
  // Keep the lookup in a ref so the entry can be found and restored from the
  // event handler itself, outside any updater.
  const trashRef = useRef<TrashEntry[]>([]);
  trashRef.current = trash;

  const restoreTrash = useCallback((id: string) => {
    const entry = trashRef.current.find((e) => e.id === id);
    if (!entry) return;
    setTrash((prev) => prev.filter((e) => e.id !== id));
    entry.restore();
  }, []);

  const removeTrash = useCallback((id: string) => {
    setTrash((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const clearTrash = useCallback(() => setTrash([]), []);

  return (
    <TrashContext.Provider value={{ trash, addTrash, restoreTrash, removeTrash, clearTrash }}>
      {children}
    </TrashContext.Provider>
  );
}

export default TrashContext;
