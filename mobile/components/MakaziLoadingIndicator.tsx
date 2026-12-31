import { useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';

import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';

type MakaziLoadingIndicatorProps = {
  size?: number;
  label?: string;
};

export default function MakaziLoadingIndicator({
  size = 36,
  label = 'Loading',
}: MakaziLoadingIndicatorProps) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const rotation = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 1100,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [rotation]);

  const spin = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const logoSize = size * 0.58;

  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={[
          styles.ring,
          {
            width: size,
            height: size,
            borderColor: theme.tintSoft,
            borderTopColor: theme.tint,
            transform: [{ rotate: spin }],
          },
        ]}
      />
      <Image
        source={require('../assets/web/makazi-go-icon.png')}
        resizeMode="cover"
        style={{ position: 'absolute', width: logoSize, height: logoSize, borderRadius: logoSize * 0.22 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: 999,
  },
});
