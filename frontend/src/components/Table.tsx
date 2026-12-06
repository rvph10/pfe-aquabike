import { createContext, ReactNode, useContext, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

// A column without a width takes the space left.
export type Column = { label: string; width?: number };

const LayoutContext = createContext<{ columns: Column[]; wide: boolean }>({ columns: [], wide: true });

function columnStyle(column: Column) {
  return column.width === undefined ? styles.fill : { flexGrow: 0, flexShrink: 1, flexBasis: column.width };
}

// Rows under a teal header. Narrower than `minWidth`, each row stacks its cells, each with its column's name.
// Past `maxBodyHeight` the rows scroll under the header, which stays in place.
export function Table({
  label,
  columns,
  minWidth,
  maxBodyHeight,
  children,
}: {
  label: string;
  columns: Column[];
  minWidth: number;
  maxBodyHeight?: number;
  children: ReactNode;
}) {
  const [width, setWidth] = useState<number>();
  const wide = width !== undefined && width >= minWidth;
  const rows = <LayoutContext.Provider value={{ columns, wide }}>{children}</LayoutContext.Provider>;

  return (
    <View role="table" accessibilityLabel={label} style={styles.frame} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {wide && (
        <View role="row" style={[styles.row, styles.head]}>
          {columns.map((column, index) => (
            <Text key={index} role="columnheader" style={[styles.headCell, columnStyle(column)]}>
              {column.label}
            </Text>
          ))}
        </View>
      )}
      {maxBodyHeight === undefined ? rows : <ScrollView style={{ maxHeight: maxBodyHeight }}>{rows}</ScrollView>}
    </View>
  );
}

// `detail` spans the whole row under its cells: a form to edit the row, an error.
export function TableRow({ index, cells, detail }: { index: number; cells: ReactNode[]; detail?: ReactNode }) {
  const { columns, wide } = useContext(LayoutContext);

  return (
    <View role="row" style={index > 0 && styles.divider}>
      <View style={wide ? styles.row : styles.stacked}>
        {cells.map((cell, cellIndex) =>
          wide ? (
            <View key={cellIndex} role="cell" style={[styles.cell, columnStyle(columns[cellIndex])]}>
              {cell}
            </View>
          ) : (
            <View key={cellIndex} role="cell" style={styles.stackedCell}>
              {cellIndex > 0 && columns[cellIndex].label !== '' && <Text style={styles.stackedLabel}>{columns[cellIndex].label}</Text>}
              {cell}
            </View>
          ),
        )}
      </View>
      {detail !== undefined && <View style={styles.detail}>{detail}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  head: {
    backgroundColor: colors.primary,
  },
  headCell: {
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  row: {
    flexDirection: 'row',
  },
  // Between rows only: the frame draws the outer lines.
  divider: {
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  cell: {
    justifyContent: 'center',
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  fill: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
  },
  stacked: {
    gap: space.s,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  stackedCell: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.m,
  },
  stackedLabel: {
    width: 90,
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.primary,
  },
  detail: {
    paddingHorizontal: space.l,
    paddingBottom: space.l,
  },
});
