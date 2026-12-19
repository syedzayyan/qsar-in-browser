import { createContext, useState, ReactNode } from 'react';

// Live progress for whatever's currently (or was last) running on the GNN
// page's worker - lifted out of that page's own component state so it
// survives navigating away and back. The worker itself (see ChemGnnContext)
// already keeps training in the background regardless of which page is
// mounted; without this, the page's local useState would just reset to
// defaults on remount, making it look like the run "forgot" it was
// training even though the worker never stopped.
export type LossEntry = { epoch: number; avgLoss: number };

export type GnnTrainingState = {
    training: boolean;
    searching: boolean;
    searchStatus: string;
    lossHistory: LossEntry[];
    targetEpochs: number;
};

const DEFAULT_TRAINING_STATE: GnnTrainingState = {
    training: false,
    searching: false,
    searchStatus: "",
    lossHistory: [],
    targetEpochs: 0,
};

interface GnnTrainingContextProps {
    gnnTraining: GnnTrainingState;
    setGnnTraining: React.Dispatch<React.SetStateAction<GnnTrainingState>>;
}

const GnnTrainingContext = createContext<GnnTrainingContextProps>({
    gnnTraining: DEFAULT_TRAINING_STATE,
    setGnnTraining: () => {},
});

interface GnnTrainingProviderProps {
    children: ReactNode;
}

export function GnnTrainingProvider({ children }: GnnTrainingProviderProps) {
    const [gnnTraining, setGnnTraining] = useState<GnnTrainingState>(DEFAULT_TRAINING_STATE);

    return (
        <GnnTrainingContext.Provider value={{ gnnTraining, setGnnTraining }}>
            {children}
        </GnnTrainingContext.Provider>
    );
}

export default GnnTrainingContext;
