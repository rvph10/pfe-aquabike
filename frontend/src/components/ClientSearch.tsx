import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { colors, fonts, sizes, space } from '../theme';
import { toLongDate } from '../utils/dates';
import { TextField } from './TextField';

export type ClientSummary = {
  id: string;
  nom: string;
  prenom: string;
  dateNaissance: string;
  sansCompte: boolean;
  actif: boolean;
};

const DELAY_MS = 250;

export function describeClient(client: ClientSummary): string {
  return `Naissance : ${toLongDate(client.dateNaissance)}${client.sansCompte ? ' · sans compte' : ''}${client.actif ? '' : ' · désactivé'}`;
}

// Searches as the employee types, by name or birth date.
export function ClientSearch({ selectedId, onSelect }: { selectedId?: string; onSelect: (client: ClientSummary) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ClientSummary[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults(undefined);
      setError(undefined);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<ClientSummary[]>(`/clients?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal }).then(
        (found) => {
          setResults(found);
          setError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setError(failure.message);
        },
      );
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <View style={styles.container}>
      <TextField
        label="Rechercher un client"
        value={query}
        onChangeText={setQuery}
        placeholder="Nom ou jj/mm/aaaa"
        autoCorrect={false}
        error={error}
      />
      {results !== undefined && (
        <>
          <Text style={styles.count}>
            {results.length === 0 ? 'Aucun client trouvé.' : results.length === 1 ? '1 client trouvé' : `${results.length} clients trouvés`}
          </Text>
          {results.length > 0 && (
            <View style={styles.list}>
              {results.map((client) => {
                const selected = client.id === selectedId;
                return (
                  <Pressable
                    key={client.id}
                    accessibilityRole="button"
                    aria-selected={selected}
                    onPress={() => onSelect(client)}
                    style={(state) => [styles.item, selected ? styles.itemSelected : isActive(state) && styles.itemHovered]}
                  >
                    <Text style={[styles.name, selected && styles.selectedText]}>
                      {client.prenom} {client.nom}
                    </Text>
                    <Text style={[styles.detail, selected && styles.selectedText]}>{describeClient(client)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      )}
    </View>
  );
}

// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

const styles = StyleSheet.create({
  container: {
    gap: space.m,
  },
  count: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  list: {
    borderWidth: sizes.border,
    borderColor: colors.border,
    borderBottomWidth: 0,
  },
  item: {
    minHeight: sizes.touch,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  itemSelected: {
    backgroundColor: colors.primary,
  },
  itemHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  selectedText: {
    color: colors.surface,
  },
});
