import { SymbolView } from 'expo-symbols';
import { StyleSheet } from 'react-native';

import { Text, View } from '@/components/Themed';

type VerifiedBadgeProps = {
  label?: string;
};

export default function VerifiedBadge({ label = 'Verified' }: VerifiedBadgeProps) {
  return (
    <View
      accessible
      accessibilityLabel={`${label} badge`}
      style={styles.badge}>
      <SymbolView
        name={{ ios: 'checkmark.seal.fill', android: 'verified', web: 'verified' }}
        size={13}
        tintColor="#16865d"
      />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#edf7f0',
  },
  label: {
    color: '#16865d',
    fontSize: 10,
    fontWeight: '800',
  },
});
