import { StyleSheet, View, type ViewProps } from 'react-native';

import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';

type GlassCardProps = ViewProps & {
  strong?: boolean;
};

export default function GlassCard({ strong = false, style, ...props }: GlassCardProps) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];

  return (
    <View
      {...props}
      style={[
        styles.card,
        {
          backgroundColor: strong ? theme.surfaceStrong : theme.surface,
          borderColor: theme.surfaceBorder,
          shadowColor: colorScheme === 'dark' ? '#000000' : '#06372b',
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 20,
    shadowOpacity: 0.07,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 7 },
    elevation: 2,
  },
});
