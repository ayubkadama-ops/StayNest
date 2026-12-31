import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { getAccountRoleAppearance } from '@/constants/accountRoleAppearance';

type RoleAvatarProps = {
  imageUrl?: string | null;
  name?: string | null;
  roles?: readonly string[];
  activeRole?: string | null;
  size?: number;
};

export default function RoleAvatar({ imageUrl, name, roles = [], activeRole, size = 42 }: RoleAvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const appearance = getAccountRoleAppearance(activeRole ? [activeRole] : roles);
  const initials = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase() || 'MG';

  useEffect(() => setImageFailed(false), [imageUrl]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name || appearance.label} profile photo, ${appearance.label}`}
      style={[
        styles.ring,
        {
          width: size + 12,
          height: size + 12,
          borderRadius: (size + 12) / 2,
          borderColor: appearance.color,
          backgroundColor: appearance.softColor,
          shadowColor: appearance.color,
        },
      ]}>
      <View style={[styles.clip, { width: size, height: size, borderRadius: size / 2 }]}>
        {imageUrl && !imageFailed ? (
          <Image
            accessible={false}
            onError={() => setImageFailed(true)}
            source={{ uri: imageUrl }}
            style={styles.image}
          />
        ) : (
          <View style={[styles.fallback, { backgroundColor: appearance.softColor }]}>
            <Text style={[styles.initials, { color: appearance.color, fontSize: Math.max(12, size * 0.3) }]}>
              {initials}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    padding: 3,
    shadowOpacity: 0.42,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  clip: { overflow: 'hidden', backgroundColor: '#e8efeb' },
  image: { width: '100%', height: '100%' },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontWeight: '800' },
});
