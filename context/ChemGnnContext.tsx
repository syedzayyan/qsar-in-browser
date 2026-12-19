import { createContext, useState, ReactNode } from 'react';

interface ChemGnnContextProps {
    chemGnn: Record<string, any>;
    setChemGnn: React.Dispatch<React.SetStateAction<any>>
}

const ChemGnnContext = createContext<ChemGnnContextProps>({
    chemGnn: {},
    setChemGnn: () => {},
});

interface ChemGnnProviderProps {
    children: ReactNode;
}

export function ChemGnnProvider({ children }: ChemGnnProviderProps) {
    const [chemGnn, setChemGnn] = useState<Record<string, any>>({});

    return (
        <ChemGnnContext.Provider value={{ chemGnn, setChemGnn }}>
            {children}
        </ChemGnnContext.Provider>
    );
}

export default ChemGnnContext;
