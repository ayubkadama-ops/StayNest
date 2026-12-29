import { StyleSheet, View } from 'react-native';

import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';

export default function GlassBackdrop() {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]}>
      <View style={[styles.wash, styles.topWash, { backgroundColor: theme.tintSoft }]} />
      <View style={[styles.wash, styles.lowerWash, { backgroundColor: theme.tintSoft }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wash: {
    position: 'absolute',
    borderRadius: 999,
    opacity: 0.5,
  },
  topWash: {
    top: -150,
    right: -140,
    width: 340,
    height: 340,
  },
  lowerWash: {
    top: 300,
    left: -175,
    width: 290,
    height: 290,
  },
});
