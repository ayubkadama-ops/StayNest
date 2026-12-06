import { useRef, useState } from 'react';
import {
  Dimensions,
  ImageBackground,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { StatusBar } from 'expo-status-bar';

import AnimatedPressable from '@/components/AnimatedPressable';
import { Text } from '@/components/Themed';

const pages = [
  {
    eyebrow: 'WELCOME TO MAKAZI GO',
    title: 'Find a place that feels like yours.',
    body: 'Explore homes, stays, rentals, land and spaces for business in one trusted marketplace.',
    image: require('../assets/web/makazi-go-hero.webp'),
    icon: { ios: 'house.fill', android: 'home', web: 'home' },
  },
  {
    eyebrow: 'EXPLORE WITH CONFIDENCE',
    title: 'Know what you are booking.',
    body: 'Compare prices, property details and verified reviews before you make a decision.',
    image: require('../assets/web/makazi-category-apartment.webp'),
    icon: { ios: 'checkmark.seal.fill', android: 'verified', web: 'verified' },
  },
  {
    eyebrow: 'A BETTER WAY TO CONNECT',
    title: 'Talk directly with local professionals.',
    body: 'Ask questions, arrange a viewing and keep your conversations and requests together.',
    image: require('../assets/web/makazi-go-family.webp'),
    icon: { ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' },
  },
  {
    eyebrow: 'FOR OWNERS AND PROFESSIONALS',
    title: 'Manage your property journey.',
    body: 'List homes, coordinate your team, respond to requests and follow every review step.',
    image: require('../assets/web/makazi-category-home.webp'),
    icon: { ios: 'building.2.fill', android: 'business', web: 'business' },
  },
  {
    eyebrow: 'YOUR NEXT MOVE STARTS HERE',
    title: 'Make yourself at home.',
    body: 'Sign in or create an account to save places and send requests. You can also explore first and join whenever you are ready.',
    image: require('../assets/web/makazi-category-commercial.webp'),
    icon: { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' },
  },
] as const;

const pageWidth = Dimensions.get('window').width;

export default function WelcomeExperience({
  onSignIn,
  onCreateAccount,
  onContinueAsGuest,
}: {
  onSignIn: () => void;
  onCreateAccount: () => void;
  onContinueAsGuest: () => void;
}) {
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const [activePage, setActivePage] = useState(0);
  const lastPage = activePage === pages.length - 1;

  const updatePage = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setActivePage(Math.max(0, Math.min(pages.length - 1, Math.round(
      event.nativeEvent.contentOffset.x / pageWidth,
    ))));
  };

  const next = () => {
    if (lastPage) return;
    const page = activePage + 1;
    scrollRef.current?.scrollTo({ x: page * pageWidth, animated: true });
    setActivePage(page);
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        onMomentumScrollEnd={updatePage}
        showsHorizontalScrollIndicator={false}
        style={styles.pages}>
        {pages.map((page, index) => (
          <ImageBackground
            key={page.eyebrow}
            resizeMode="cover"
            source={page.image}
            style={[styles.page, { width: pageWidth }]}>
            <View style={styles.shade} />
            <View style={styles.topBar}>
              <Text style={styles.brand}>makazi<Text style={styles.brandAccent}>go</Text></Text>
              <Text style={styles.pageCount}>{index + 1} / {pages.length}</Text>
            </View>
            <View style={styles.hero}>
              <View style={styles.iconGlass}>
                <SymbolView name={page.icon} size={29} tintColor="#fff" />
              </View>
              <View style={styles.copyGlass}>
                <Text style={styles.eyebrow}>{page.eyebrow}</Text>
                <Text accessibilityRole="header" style={styles.title}>{page.title}</Text>
                <Text style={styles.body}>{page.body}</Text>
                {index === pages.length - 1 ? (
                  <View style={styles.actions}>
                    <AnimatedPressable accessibilityRole="button" onPress={onSignIn} style={styles.primaryButton}>
                      <Text style={styles.primaryButtonText}>Sign in</Text>
                    </AnimatedPressable>
                    <AnimatedPressable accessibilityRole="button" onPress={onCreateAccount} style={styles.secondaryButton}>
                      <Text style={styles.secondaryButtonText}>Create account</Text>
                    </AnimatedPressable>
                    <AnimatedPressable accessibilityRole="button" onPress={onContinueAsGuest} style={styles.guestButton}>
                      <Text style={styles.guestText}>Continue as guest</Text>
                    </AnimatedPressable>
                  </View>
                ) : (
                  <AnimatedPressable accessibilityRole="button" onPress={next} style={styles.nextButton}>
                    <Text style={styles.nextText}>Continue</Text>
                    <SymbolView name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }} size={17} tintColor="#07382b" />
                  </AnimatedPressable>
                )}
              </View>
            </View>
            <View style={styles.bottom}>
              <View accessibilityLabel={`Welcome screen ${activePage + 1} of ${pages.length}`} style={styles.dots}>
                {pages.map((item, dotIndex) => (
                  <View key={item.eyebrow} style={[styles.dot, activePage === dotIndex && styles.activeDot]} />
                ))}
              </View>
              <Text style={styles.swipeHint}>{lastPage ? 'Swipe to revisit' : 'Swipe to explore'}</Text>
            </View>
          </ImageBackground>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#062b22' },
  pages: { flex: 1 },
  page: { flex: 1, minHeight: '100%', justifyContent: 'space-between', paddingTop: 60, paddingBottom: 34, paddingHorizontal: 24 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(2, 24, 18, 0.53)' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: '#fff', fontSize: 22, fontWeight: '900', letterSpacing: -0.8 },
  brandAccent: { color: '#a7e8c1' },
  pageCount: { color: 'rgba(255,255,255,0.82)', fontSize: 13, fontWeight: '700' },
  hero: { flex: 1, justifyContent: 'center', gap: 18, paddingVertical: 28 },
  iconGlass: { width: 62, height: 62, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(255,255,255,0.16)' },
  copyGlass: { padding: 22, gap: 13, borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.34)', backgroundColor: 'rgba(9, 40, 30, 0.66)' },
  eyebrow: { color: '#a7e8c1', fontSize: 10, fontWeight: '900', letterSpacing: 1.7 },
  title: { color: '#fff', fontSize: 32, lineHeight: 38, fontWeight: '900', letterSpacing: -0.6 },
  body: { color: 'rgba(255,255,255,0.9)', fontSize: 15, lineHeight: 23 },
  nextButton: { minHeight: 52, marginTop: 8, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 17, backgroundColor: '#b8f0ce' },
  nextText: { color: '#07382b', fontSize: 15, fontWeight: '800' },
  actions: { gap: 10, marginTop: 4 },
  primaryButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: '#0b8d63' },
  primaryButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  secondaryButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.58)', backgroundColor: 'rgba(255,255,255,0.12)' },
  secondaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  guestButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  guestText: { color: '#d8f6e2', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  bottom: { alignItems: 'center', gap: 10 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.42)' },
  activeDot: { width: 24, backgroundColor: '#b8f0ce' },
  swipeHint: { color: 'rgba(255,255,255,0.78)', fontSize: 12, fontWeight: '600' },
});
