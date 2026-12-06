import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
} from 'react-native';

import { Text, View } from '@/components/Themed';

type AdminImagePreviewProps = {
  title: string;
  imageUrl?: string | null;
  getImageUrl?: () => Promise<string>;
  openOriginal?: () => Promise<void>;
  children: ReactNode;
};

export default function AdminImagePreview({
  title,
  imageUrl,
  getImageUrl,
  openOriginal,
  children,
}: AdminImagePreviewProps) {
  const [visible, setVisible] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingOriginal, setOpeningOriginal] = useState(false);
  const requestGeneration = useRef(0);

  const close = () => {
    requestGeneration.current += 1;
    setVisible(false);
    setPreviewUrl(null);
    setLoading(false);
    setError(null);
    setOpeningOriginal(false);
  };

  const open = async () => {
    const generation = ++requestGeneration.current;
    setVisible(true);
    setPreviewUrl(null);
    setLoading(true);
    setError(null);
    try {
      const url = getImageUrl ? await getImageUrl() : imageUrl;
      if (generation !== requestGeneration.current) return;
      if (!url) throw new Error('No image is available for this record.');
      setPreviewUrl(url);
    } catch (requestError: unknown) {
      if (generation !== requestGeneration.current) return;
      setLoading(false);
      setError(requestError instanceof Error ? requestError.message : 'The image could not be loaded.');
    }
  };

  const viewOriginal = async () => {
    if (!openOriginal || openingOriginal) return;
    setOpeningOriginal(true);
    setError(null);
    try {
      await openOriginal();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The original file could not be opened.');
    } finally {
      setOpeningOriginal(false);
    }
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Preview ${title}`} onPress={() => { void open(); }}>
        {children}
      </Pressable>
      <Modal
        animationType="fade"
        onRequestClose={close}
        statusBarTranslucent
        transparent
        visible={visible}>
        <View style={styles.overlay}>
          <View style={styles.toolbar}>
            <Text accessibilityRole="header" style={styles.title} numberOfLines={2}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close preview" onPress={close} style={styles.closeButton}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          <View style={styles.imageStage}>
            {previewUrl ? (
              <Image
                accessibilityLabel={title}
                onError={() => {
                  setLoading(false);
                  setError('This file could not be displayed as an image. Open the original file to view it.');
                }}
                onLoadEnd={() => setLoading(false)}
                onLoadStart={() => setLoading(true)}
                resizeMode="contain"
                source={{ uri: previewUrl }}
                style={styles.image}
              />
            ) : null}
            {loading ? <ActivityIndicator color="#ffffff" size="large" /> : null}
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          </View>
          {openOriginal ? (
            <Pressable
              accessibilityRole="button"
              disabled={openingOriginal}
              onPress={() => { void viewOriginal(); }}
              style={styles.originalButton}>
              {openingOriginal
                ? <ActivityIndicator color="#173222" />
                : <Text style={styles.originalText}>Open original file</Text>}
            </Pressable>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, padding: 18, backgroundColor: 'rgba(7, 17, 12, 0.84)' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52 },
  title: { flex: 1, color: '#ffffff', fontSize: 16, fontWeight: '800' },
  closeButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 999, backgroundColor: '#ffffff' },
  closeText: { color: '#173222', fontSize: 12, fontWeight: '800' },
  imageStage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  error: { padding: 16, color: '#ffffff', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  originalButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginBottom: 8, borderRadius: 999, backgroundColor: '#ffffff' },
  originalText: { color: '#173222', fontSize: 13, fontWeight: '800' },
});
