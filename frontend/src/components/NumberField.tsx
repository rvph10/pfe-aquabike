import { UnitInput } from './UnitInput';

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  // Written in the field, after the number: "semaines", "places".
  unit: string;
  // Under the field, while there is no error: what the number means, such as "soit environ 4 mois".
  hint?: string;
  error?: string;
  onSubmitEditing?: () => void;
};

// A whole number from `min` to `max`. Only digits are kept as they are typed, and the range is written under the
// label, so it is known before an error.
export function NumberField({ value, onChange, min, max, ...field }: Props) {
  return (
    <UnitInput
      {...field}
      note={`De ${min} à ${max}`}
      value={value}
      onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, String(max).length))}
      keyboardType="number-pad"
      inputMode="numeric"
    />
  );
}
