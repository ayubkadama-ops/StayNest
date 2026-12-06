import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

export type HapticKind = 'tap' | 'success' | 'warning' | 'error';

export async function playHaptic(kind: HapticKind): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    if (kind === 'tap') {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      return;
    }

    await Haptics.notificationAsync(
      kind === 'success'
        ? Haptics.NotificationFeedbackType.Success
        : kind === 'warning'
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Error,
    );
  } catch (error) {
    console.warn('Haptic feedback is unavailable:', error);
  }
}
