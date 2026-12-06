import { useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
} from 'react-native';

import { Text, View } from '@/components/Themed';
import type { ProfessionalApprovalNotice } from '@/constants/professionalApprovalEvents';

type Props = {
  notice: ProfessionalApprovalNotice | null;
  onClose: () => void;
};

export default function ProfessionalApprovalModal({ notice, onClose }: Props) {
  const [linkError, setLinkError] = useState<string | null>(null);
  if (!notice) return null;

  const openLink = async (url: string) => {
    try {
      await Linking.openURL(url);
      setLinkError(null);
    } catch (error: unknown) {
      setLinkError(error instanceof Error ? error.message : 'The support link could not be opened.');
    }
  };
  const whatsappUrl = notice.contact.whatsapp
    ? `https://wa.me/${notice.contact.whatsapp}`
    : notice.supportLink;

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.backdrop}>
        <View accessibilityRole="alert" style={styles.card}>
          <Text style={styles.eyebrow}>PROFESSIONAL ACCOUNT REVIEW</Text>
          <Text accessibilityRole="header" style={styles.title}>
            {notice.status === 'rejected' ? 'Approval is still required' : 'Your profile is under review'}
          </Text>
          <Text style={styles.message}>{notice.message}</Text>
          <Text style={styles.contactTitle}>Contact an administrator</Text>
          {notice.contact.email ? (
            <Pressable accessibilityRole="button" onPress={() => void openLink(`mailto:${notice.contact.email}`)} style={styles.contactButton}>
              <Text style={styles.contactText}>Email {notice.contact.email}</Text>
            </Pressable>
          ) : null}
          {whatsappUrl ? (
            <Pressable accessibilityRole="button" onPress={() => void openLink(whatsappUrl)} style={styles.contactButton}>
              <Text style={styles.contactText}>
                WhatsApp support{notice.contact.displayPhone ? ` · ${notice.contact.displayPhone}` : ''}
              </Text>
            </Pressable>
          ) : null}
          {linkError ? <Text accessibilityRole="alert" style={styles.error}>{linkError}</Text> : null}
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.primaryButton}>
            <Text style={styles.primaryText}>Continue</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(7, 24, 17, 0.42)' },
  card: { padding: 22, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(220,232,223,0.88)', backgroundColor: 'rgba(255,255,255,0.92)' },
  eyebrow: { color: '#087f5b', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 9, color: '#173222', fontSize: 22, lineHeight: 28, fontWeight: '800' },
  message: { marginTop: 10, color: '#53665b', fontSize: 14, lineHeight: 21 },
  contactTitle: { marginTop: 18, color: '#173222', fontSize: 13, fontWeight: '800' },
  contactButton: { marginTop: 8, paddingVertical: 11, paddingHorizontal: 13, borderRadius: 11, backgroundColor: '#eef7f1' },
  contactText: { color: '#087f5b', fontSize: 13, fontWeight: '700' },
  error: { marginTop: 8, color: '#9b2c1f', fontSize: 12 },
  primaryButton: { marginTop: 18, alignItems: 'center', paddingVertical: 13, borderRadius: 12, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
