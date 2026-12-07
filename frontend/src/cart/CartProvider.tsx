import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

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
  // Adds one of this pass. On the website it also opens the cart, so the client sees what was added; the app shows
  // the count on the prices page instead.
  add: (line: Omit<CartLine, 'quantite'>) => void;
  setQuantite: (formuleId: number, quantite: number) => void;
  remove: (formuleId: number) => void;
  clear: () => void;
  open: () => void;
  close: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

const STORAGE_KEY = 'kineline.cart';

// On the web, paying on Stripe leaves the app and reloads it on return: the cart is kept in
// localStorage so it survives. On phones the app stays open behind the browser, memory is enough.
function loadCart(): CartLine[] {
  if (Platform.OS !== 'web') return [];
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as CartLine[];
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(loadCart);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  }, [lines]);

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
        if (Platform.OS === 'web') setIsOpen(true);
      },
      setQuantite: (formuleId, quantite) =>
        setLines((current) =>
          quantite <= 0
            ? current.filter((l) => l.formuleId !== formuleId)
            : current.map((l) => (l.formuleId === formuleId ? { ...l, quantite } : l)),
        ),
      remove: (formuleId) => setLines((current) => current.filter((l) => l.formuleId !== formuleId)),
      // Keeps the same array when already empty, so callers in an effect do not re-render forever.
      clear: () => setLines((current) => (current.length === 0 ? current : [])),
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
