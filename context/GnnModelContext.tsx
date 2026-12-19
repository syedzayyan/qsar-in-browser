import { createContext, useState, ReactNode } from 'react';

// Metadata about the last GNN model trained on /tools/ml/gnn, so other pages
// (Screen, Generative Chemistry) can offer "score with the GNN model" once
// one exists, alongside the classical RF/XGBoost pipeline. The trained
// model itself lives in the chem_gnn_rs worker (see ChemGnnContext) - this
// just tracks whether that worker currently has one trained and ready.
export type GnnModelState = {
    ready: boolean;
    task: "regression" | "classification" | null;
    label: string | null;
};

interface GnnModelContextProps {
    gnnModel: GnnModelState;
    setGnnModel: React.Dispatch<React.SetStateAction<GnnModelState>>;
}

const DEFAULT_GNN_MODEL: GnnModelState = { ready: false, task: null, label: null };

const GnnModelContext = createContext<GnnModelContextProps>({
    gnnModel: DEFAULT_GNN_MODEL,
    setGnnModel: () => {},
});

interface GnnModelProviderProps {
    children: ReactNode;
}

export function GnnModelProvider({ children }: GnnModelProviderProps) {
    const [gnnModel, setGnnModel] = useState<GnnModelState>(DEFAULT_GNN_MODEL);

    return (
        <GnnModelContext.Provider value={{ gnnModel, setGnnModel }}>
            {children}
        </GnnModelContext.Provider>
    );
}

export default GnnModelContext;
