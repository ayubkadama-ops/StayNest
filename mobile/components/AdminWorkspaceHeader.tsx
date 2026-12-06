import { useEffect, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Href, useRouter } from 'expo-router';
import { ActivityIndicator, Alert, Image, Platform, Pressable, StyleSheet } from 'react-native';
import { File as ExpoFile } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { Text, View } from '@/components/Themed';
import { useAuth } from '@/components/AuthProvider';
import { resolveMediaUrl, uploadAdminProfilePhoto } from '@/constants/marketplaceApi';

export default function AdminWorkspaceHeader() {
  const router = useRouter();
  const { user, signOut, refresh } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [updatedAvatarUrl, setUpdatedAvatarUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const avatarUrl = resolveMediaUrl(updatedAvatarUrl ?? user?.profileImageUrl ?? user?.avatarUrl ?? null, 96);
  const initials = [user?.firstName, user?.lastName]
    .map((name) => name?.trim().charAt(0))
    .filter(Boolean)
    .join('')
    .toUpperCase() || 'A';

  useEffect(() => {
    setUpdatedAvatarUrl(null);
  }, [user?.avatarUrl, user?.profileImageUrl]);

  const updateProfilePhoto = async () => {
    setError(null);
    setUploadingPhoto(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError('Allow photo library access to choose an administrator profile photo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) {
        setError('No profile photo was selected.');
        return;
      }
      const filename = asset.fileName || `admin-profile-${Date.now()}.jpg`;
      const mimeType = asset.mimeType || 'image/jpeg';
      const file = Platform.OS === 'web'
        ? new globalThis.File(
          [await fetch(asset.uri).then((response) => {
            if (!response.ok) throw new Error('The selected profile photo could not be read.');
            return response.blob();
          })],
          filename,
          { type: mimeType },
        )
        : new ExpoFile(asset.uri);
      const photoUrl = await uploadAdminProfilePhoto(file, filename);
      setUpdatedAvatarUrl(photoUrl);
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The administrator profile photo could not be updated.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const confirmSignOut = () => {
    Alert.alert('Sign out of admin?', 'You will need to sign in again to continue.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          setSigningOut(true);
          setError(null);
          void signOut()
            .then(() => router.replace('/(tabs)/account'))
            .catch((requestError: unknown) => {
              setError(requestError instanceof Error ? requestError.message : 'Sign-out could not be completed.');
            })
            .finally(() => setSigningOut(false));
        },
      },
    ]);
  };

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.brand}>MAKAZI GO · ADMIN</Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityHint="Open the administrator account and profile"
            accessibilityLabel="Admin account"
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/account' as Href)}
            style={styles.actionButton}>
            {avatarUrl ? (
              <Image accessibilityLabel="Admin profile photo" source={{ uri: avatarUrl }} style={styles.avatar} />
            ) : (
              <Text style={styles.avatarInitials}>{initials}</Text>
            )}
          </Pressable>
          <Pressable
            accessibilityHint="Choose and upload a new administrator profile photo"
            accessibilityLabel="Update admin profile photo"
            accessibilityRole="button"
            disabled={uploadingPhoto}
            onPress={() => { void updateProfilePhoto(); }}
            style={[styles.actionButton, uploadingPhoto && styles.disabledButton]}>
            {uploadingPhoto ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <SymbolView
                name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }}
                size={20}
                tintColor="#ffffff"
              />
            )}
          </Pressable>
          <Pressable
            accessibilityHint="Open administrator settings and controls"
            accessibilityLabel="Admin settings"
            accessibilityRole="button"
            onPress={() => router.push('/admin-settings?section=hub' as Href)}
            style={styles.actionButton}>
            <SymbolView
              name={{ ios: 'gearshape.fill', android: 'settings', web: 'settings' }}
              size={21}
              tintColor="#ffffff"
            />
          </Pressable>
          <Pressable
            accessibilityLabel="Sign out of admin"
            accessibilityRole="button"
            disabled={signingOut}
            onPress={confirmSignOut}
            style={[styles.actionButton, signingOut && styles.disabledButton]}>
            <SymbolView
              name={{ ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' }}
              size={21}
              tintColor="#ffffff"
            />
          </Pressable>
        </View>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  brand: {
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  actionButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#06694b',
    backgroundColor: '#087f5b',
  },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#e5eee8' },
  avatarInitials: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  disabledButton: { opacity: 0.5 },
  error: { marginBottom: 8, color: '#a12622', fontSize: 12, lineHeight: 17 },
});
