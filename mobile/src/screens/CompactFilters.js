import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { ChevronDown, ChevronUp, Check } from 'lucide-react-native';

// Keep the trigger compact; show the options in a single full-width panel.
export function FilterControl({ label, value, expanded, onPress, colors, style }) {
  const Arrow = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={[styles.field, style]}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}
        accessibilityState={{ expanded }} onPress={onPress} activeOpacity={0.7}
        style={[styles.control, { backgroundColor: colors.surface, borderColor: expanded ? colors.primary : colors.border }]}>
        <Text style={[styles.value, { color: colors.textPrimary }]}>{value}</Text>
        <Arrow size={16} color={colors.textSecondary} />
      </TouchableOpacity>
    </View>
  );
}

export function FilterOptions({ options, value, onSelect, colors, label }) {
  return (
    <View style={[styles.options, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 240 }}>
        {options.map((option, index) => {
          const selected = option.value === value;
          return (
            <TouchableOpacity key={option.value} accessibilityRole="radio"
              accessibilityLabel={`${label}: ${option.label}`} accessibilityState={{ checked: selected }}
              onPress={() => onSelect(option.value)} activeOpacity={0.7}
              style={[styles.option, { backgroundColor: selected ? colors.selection : colors.surface,
                borderBottomWidth: index === options.length - 1 ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
              <Text style={[styles.value, { color: selected ? colors.primary : colors.textPrimary }]}>{option.label}</Text>
              {selected && <Check size={16} color={colors.primary} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { flex: 1, minWidth: 0, gap: 5 },
  label: { fontSize: 12, fontWeight: '400' },
  control: { minHeight: 48, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderRadius: 8,
    flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '400' },
  options: { borderWidth: 1, borderRadius: 8, overflow: 'hidden', marginTop: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, paddingVertical: 10 },
});
