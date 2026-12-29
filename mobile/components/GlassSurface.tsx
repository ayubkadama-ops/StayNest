import { BlurView, type BlurViewProps } from 'expo-blur';
import { StyleSheet } from 'react-native';

import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';

type GlassSurfaceProps = Omit<BlurViewProps, 'blurMethod' | 'tint'> & {
  intensity?: number;
};

export default function GlassSurface({ intensity = 22, style, ...props }: GlassSurfaceProps) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];

  return (
    <BlurView
      {...props}
      blurMethod="dimezisBlurViewSdk31Plus"
      intensity={intensity}
      tint={colorScheme}
      style={[
        styles.surface,
        {
          backgroundColor: theme.surfaceStrong,
          borderColor: theme.surfaceBorder,
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  surface: {
    borderWidth: 1,
    borderRadius: 22,
    overflow: 'hidden',
  },
});
