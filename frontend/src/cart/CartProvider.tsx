import { createContext, ReactNode, useContext, useMemo, useState } from 'react';

// Name and price are kept for display only: the server recalculates the order from the ids.
export type CartLine = {
  formuleId: number;
  activite: string;
  nom: string;
  prix: number;
  quantite: number;
};

type CartContextValue = {
  lines: CartLine[];
  count: number;
  total: number;
  isOpen: boolean;
  // Adds one of this pass and opens the cart, so the client sees what was added.
  add: (line: Omit<CartLine, 'quantite'>) => void;
  setQuantite: (formuleId: number, quantite: number) => void;
  remove: (formuleId: number) => void;
  clear: () => void;
  open: () => void;
  close: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

// In memory only: closing the app empties the cart.
export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      count: lines.reduce((sum, line) => sum + line.quantite, 0),
      total: lines.reduce((sum, line) => sum + line.prix * line.quantite, 0),
      isOpen,
      add: (line) => {
        setLines((current) =>
          current.some((l) => l.formuleId === line.formuleId)
            ? current.map((l) => (l.formuleId === line.formuleId ? { ...l, quantite: l.quantite + 1 } : l))
            : [...current, { ...line, quantite: 1 }],
        );
        setIsOpen(true);
      },
      setQuantite: (formuleId, quantite) =>
        setLines((current) =>
          quantite <= 0
            ? current.filter((l) => l.formuleId !== formuleId)
            : current.map((l) => (l.formuleId === formuleId ? { ...l, quantite } : l)),
        ),
      remove: (formuleId) => setLines((current) => current.filter((l) => l.formuleId !== formuleId)),
      clear: () => setLines([]),
      open: () => setIsOpen(true),
      close: () => setIsOpen(false),
    }),
    [lines, isOpen],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (context === null) throw new Error('useCart must be used inside CartProvider');
  return context;
}
