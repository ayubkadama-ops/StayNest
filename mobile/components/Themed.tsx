/**
 * Learn more about Light and Dark modes:
 * https://docs.expo.io/guides/color-schemes/
 */
import {
  StyleSheet,
  Text as DefaultText,
  View as DefaultView,
  type TextProps as NativeTextProps,
  type ViewProps as NativeViewProps,
} from 'react-native';

import { useColorScheme } from './useColorScheme';

import Colors from '@/constants/Colors';

type ThemeProps = {
  lightColor?: string;
  darkColor?: string;
};

export type TextProps = ThemeProps & NativeTextProps;
export type ViewProps = ThemeProps & NativeViewProps;

export function useThemeColor(
  props: { light?: string; dark?: string },
  colorName: keyof typeof Colors.light & keyof typeof Colors.dark
) {
  const theme = useColorScheme();
  const colorFromProps = props[theme];

  if (colorFromProps) {
    return colorFromProps;
  } else {
    return Colors[theme][colorName];
  }
}

export function Text(props: TextProps) {
  const { style, lightColor, darkColor, ...otherProps } = props;
  const color = useThemeColor({ light: lightColor, dark: darkColor }, 'text');

  return <DefaultText style={StyleSheet.flatten([{ color }, style])} {...otherProps} />;
}

export function View(props: ViewProps) {
  const { style, lightColor, darkColor, ...otherProps } = props;
  const themeBackground = useThemeColor({ light: lightColor, dark: darkColor }, 'background');
  const backgroundColor = lightColor || darkColor ? themeBackground : 'transparent';

  return <DefaultView style={StyleSheet.flatten([{ backgroundColor }, style])} {...otherProps} />;
}
