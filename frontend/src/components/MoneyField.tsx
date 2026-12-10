import { centsOf, formatAmount } from '../utils/prices';
import { UnitInput } from './UnitInput';

type Props = {
  label: string;
  // As typed: "12,50", "12.5", "1 200 €". Read it with `centsOf`.
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  onSubmitEditing?: () => void;
};

// An amount in euros. Comma or point, spaces and the euro sign are all accepted; leaving the field writes the
// amount back as "12,50".
export function MoneyField({ value, onChange, ...field }: Props) {
  return (
    <UnitInput
      {...field}
      note="Par exemple 120 ou 12,50"
      unit="€"
      value={value}
      onChangeText={onChange}
      onBlur={() => {
        const cents = centsOf(value);
        if (cents !== null) onChange(formatAmount(cents));
      }}
      keyboardType="decimal-pad"
      inputMode="decimal"
    />
  );
}
