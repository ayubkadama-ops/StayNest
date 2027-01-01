import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
} from 'react-native';
import { Link, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import RoleAvatar from '@/components/RoleAvatar';
import { useAuth } from '@/components/AuthProvider';
import AnimatedPressable from '@/components/AnimatedPressable';
import GoogleAuthButton from '@/components/GoogleAuthButton';
import { playHaptic } from '@/constants/haptics';
import {
  changeAccountPassword,
  exchangeGoogleAuth,
  getOwnerDashboard,
  requestPasswordReset,
  resolveMediaUrl,
} from '@/constants/marketplaceApi';
import type { SessionUser } from '@/constants/marketplaceApi';
import { isListingCategory } from '@/constants/listingCategories';

export default function AccountScreen() {
  const { user, loading, error: sessionError, signIn, signInAdminGate, signOut, stopImpersonation, refresh } = useAuth();
  const params = useLocalSearchParams<{
    returnListingCategory?: string | string[];
    returnTo?: string | string[];
    googleAuthCode?: string | string[];
    googleAuthError?: string | string[];
  }>();
  const rawReturnCategory = Array.isArray(params.returnListingCategory)
    ? params.returnListingCategory[0]
    : params.returnListingCategory;
  const returnListingCategory = isListingCategory(rawReturnCategory) ? rawReturnCategory : null;
  const rawReturnTo = Array.isArray(params.returnTo) ? params.returnTo[0] : params.returnTo;
  const callbackCode = Array.isArray(params.googleAuthCode) ? params.googleAuthCode[0] : params.googleAuthCode;
  const callbackError = Array.isArray(params.googleAuthError) ? params.googleAuthError[0] : params.googleAuthError;
  const returnTo = rawReturnTo?.startsWith('/')
    && !rawReturnTo.startsWith('//')
    && !rawReturnTo.startsWith('/(tabs)/account')
    && !rawReturnTo.startsWith('/signup')
    ? rawReturnTo
    : null;
  const router = useRouter();
  const [adminMode, setAdminMode] = useState(false);
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordUpdating, setPasswordUpdating] = useState(false);
  const handledGoogleCode = useRef<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [googleAuthCode, setGoogleAuthCode] = useState<string | null>(null);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [awaitingMfa, setAwaitingMfa] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [ownerIdentityStatus, setOwnerIdentityStatus] = useState<string | null>(null);
  const [ownerIdentityError, setOwnerIdentityError] = useState<string | null>(null);
  const [ownerIdentityRetry, setOwnerIdentityRetry] = useState(0);
  const avatarUrl = resolveMediaUrl(user?.profileImageUrl ?? user?.avatarUrl ?? null, 128);
  const hasProfessionalRole = Boolean(user?.roles.some((role) => (
    ['agent', 'property_owner', 'agency', 'developer'].includes(role)
  )));
  const usesOwnerIdentityStatus = user?.roles.includes('property_owner') === true
    && (user.activeRole === 'property_owner' || user.activeRole === null);
  const canManageProfessionalProfile = hasProfessionalRole
    && (!user?.isSubAgent || user.permissions.includes('profile.manage'));

  useEffect(() => {
    if (!user || !usesOwnerIdentityStatus) {
      setOwnerIdentityStatus(null);
      setOwnerIdentityError(null);
      return undefined;
    }

    let active = true;
    setOwnerIdentityStatus(null);
    setOwnerIdentityError(null);
    void getOwnerDashboard()
      .then((dashboard) => {
        if (active) setOwnerIdentityStatus(dashboard.identity.status);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setOwnerIdentityError(requestError instanceof Error
            ? requestError.message
            : 'Owner identity approval could not be checked.');
        }
      });

    return () => { active = false; };
  }, [ownerIdentityRetry, user?.id, user?.activeRole, usesOwnerIdentityStatus]);

  const finishSignIn = async (signedInUser: SessionUser) => {
    void playHaptic('success');
    if (signedInUser.requirePasswordChange) {
      setPassword('');
      setMfaCode('');
      setAwaitingMfa(false);
      setGoogleAuthCode(null);
      return;
    }
    if (signedInUser.roles.includes('administrator')) {
      setPassword('');
      setMfaCode('');
      setAwaitingMfa(false);
      setGoogleAuthCode(null);
      router.replace('/admin?section=dashboard');
      return;
    }
    if (returnListingCategory) {
      const hasHostRole = signedInUser.roles.some((role) => (
        ['agent', 'property_owner', 'agency', 'developer'].includes(role)
      ));
      const canCreateListing = hasHostRole
        && (!signedInUser.isSubAgent || signedInUser.permissions.includes('listings.create'));
      if (canCreateListing) {
        setPassword('');
        setMfaCode('');
        setAwaitingMfa(false);
        setGoogleAuthCode(null);
        router.replace(`../agent-listing?category=${returnListingCategory}`);
        return;
      }
      setFormError('You signed in, but this account is not allowed to host listings. Use an active agent, owner, agency, or developer account.');
    } else if (returnTo) {
      setPassword('');
      setMfaCode('');
      setAwaitingMfa(false);
      setGoogleAuthCode(null);
      router.replace(returnTo as Href);
      return;
    }
    setPassword('');
    setMfaCode('');
    setAwaitingMfa(false);
    setGoogleAuthCode(null);
  };

  const handleGoogleCode = async (code: string) => {
    const result = await exchangeGoogleAuth(code);
    if ('mfaRequired' in result && result.mfaRequired) {
      setGoogleAuthCode(code);
      setAwaitingMfa(true);
      setFormError('Enter your authenticator code to finish Google sign-in.');
      return;
    }
    if ('signupRequired' in result) {
      router.push({
        pathname: '/signup',
        params: {
          googleAuthCode: code,
          ...(returnTo ? { returnTo } : {}),
        },
      });
      return;
    }
    await refresh();
    await finishSignIn(result.user);
  };

  useEffect(() => {
    if (callbackError) {
      setFormError(callbackError);
      return;
    }
    if (!callbackCode || handledGoogleCode.current === callbackCode) return;
    handledGoogleCode.current = callbackCode;
    setFormError(null);
    void handleGoogleCode(callbackCode).catch((requestError: unknown) => {
      setFormError(requestError instanceof Error ? requestError.message : 'Google sign-in could not be completed.');
    });
  }, [callbackCode, callbackError]);

  const submitTemporaryPassword = async () => {
    setFormError(null);
    if (newPassword !== confirmNewPassword) {
      setFormError('The new passwords do not match.');
      return;
    }
    setPasswordUpdating(true);
    try {
      await changeAccountPassword('', newPassword, false);
      setNewPassword('');
      setConfirmNewPassword('');
      await refresh();
      void playHaptic('success');
    } catch (requestError: unknown) {
      void playHaptic('error');
      setFormError(requestError instanceof Error ? requestError.message : 'The password could not be updated.');
    } finally {
      setPasswordUpdating(false);
    }
  };

  const submit = async () => {
    if (adminMode && !username.trim()) {
      setFormError('Enter your administrator username.');
      return;
    }
    if (!adminMode && !googleAuthCode
      && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginIdentifier.trim())
      && !/^[A-Za-z0-9._-]{3,120}$/.test(loginIdentifier.trim())) {
      setFormError('Enter a valid email address or username.');
      return;
    }
    if (!password && !googleAuthCode) {
      setFormError('Enter your password.');
      return;
    }
    if (awaitingMfa && !mfaCode.trim()) {
      setFormError('Enter your authenticator code.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      if (adminMode) {
        await signInAdminGate(username, password);
        void playHaptic('success');
        setPassword('');
        setMfaCode('');
        setAwaitingMfa(false);
        router.replace('/admin?section=dashboard');
        return;
      } else {
        const result = googleAuthCode
          ? await exchangeGoogleAuth(googleAuthCode, awaitingMfa ? mfaCode : undefined)
          : await signIn(loginIdentifier, password, rememberMe, awaitingMfa ? mfaCode : undefined);
        if ('signupRequired' in result) {
          setFormError('No Makazi Go account is linked to this Google profile. Create an account with Google to continue.');
          return;
        }
        if ('mfaRequired' in result && result.mfaRequired) {
          void playHaptic('tap');
          setAwaitingMfa(true);
          setFormError(null);
          return;
        }
        if (!('user' in result)) throw new Error('The server could not complete sign-in.');
        if (googleAuthCode) await refresh();
        await finishSignIn(result.user);
      }
      setPassword('');
      setMfaCode('');
      setAwaitingMfa(false);
    } catch (requestError: unknown) {
      void playHaptic('error');
      setFormError(
        requestError instanceof Error
          ? requestError.message
          : 'Sign-in could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setFormError(null);
    try {
      await signOut();
      setPassword('');
      setMfaCode('');
      setAwaitingMfa(false);
    } catch (requestError: unknown) {
      void playHaptic('error');
      setFormError(
        requestError instanceof Error
          ? requestError.message
          : 'Sign-out could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStopImpersonation = async () => {
    setBusy(true);
    setFormError(null);
    try {
      await stopImpersonation();
      router.replace('/(tabs)/admin');
    } catch (requestError: unknown) {
      setFormError(requestError instanceof Error ? requestError.message : 'Impersonation could not be stopped.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail.trim())) {
      setFormError('Enter a valid email address.');
      setRecoveryMessage(null);
      return;
    }
    setRecoveryBusy(true);
    setRecoveryMessage(null);
    setFormError(null);
    try {
      setRecoveryMessage(await requestPasswordReset(recoveryEmail));
    } catch (requestError: unknown) {
      setFormError(
        requestError instanceof Error
          ? requestError.message
          : 'Password recovery could not be requested.',
      );
    } finally {
      setRecoveryBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoidingView}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag">
        <Text style={styles.eyebrow}>MAKAZI GO</Text>
        <Text accessibilityRole="header" style={styles.title}>
          {user ? 'Your account' : adminMode ? 'Administrator access' : 'Welcome back'}
        </Text>

        {loading && !user ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#087f5b" size="large" />
            <Text style={styles.bodyText}>Checking your session…</Text>
          </View>
        ) : user ? (
          user.requirePasswordChange ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>SECURITY REQUIRED</Text>
              <Text accessibilityRole="header" style={styles.name}>Set a new password</Text>
              <Text style={styles.bodyText}>
                Your administrator issued a temporary password. Create a private password to finish signing in and continue to your account.
              </Text>
              <TextInput
                accessibilityLabel="New password"
                autoComplete="new-password"
                onChangeText={setNewPassword}
                placeholder="New password"
                placeholderTextColor="#718176"
                secureTextEntry
                style={styles.input}
                textContentType="newPassword"
                value={newPassword}
              />
              <TextInput
                accessibilityLabel="Confirm new password"
                autoComplete="new-password"
                onChangeText={setConfirmNewPassword}
                onSubmitEditing={() => void submitTemporaryPassword()}
                placeholder="Confirm new password"
                placeholderTextColor="#718176"
                returnKeyType="done"
                secureTextEntry
                style={styles.input}
                textContentType="newPassword"
                value={confirmNewPassword}
              />
              <Text style={styles.bodyText}>At least 12 characters with three character types.</Text>
              {formError ? <Text accessibilityRole="alert" style={styles.errorText}>{formError}</Text> : null}
              <AnimatedPressable
                accessibilityRole="button"
                disabled={passwordUpdating}
                onPress={() => void submitTemporaryPassword()}
                style={[styles.primaryButton, passwordUpdating && styles.disabled]}>
                {passwordUpdating
                  ? <ActivityIndicator color="#fff" />
                  : <Text style={styles.primaryButtonText}>Save new password</Text>}
              </AnimatedPressable>
              <AnimatedPressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void handleSignOut()}
                style={[styles.secondaryButton, busy && styles.disabled]}>
                <Text style={styles.secondaryButtonText}>Sign out</Text>
              </AnimatedPressable>
            </View>
          ) : <View style={styles.card}>
            {user.isImpersonating ? (
              <View accessibilityRole="alert" style={styles.impersonationNotice}>
                <Text style={styles.impersonationText}>You are viewing the app as another account. Actions are performed as that user.</Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => { void handleStopImpersonation(); }}
                  style={[styles.primaryButton, busy && styles.disabled]}>
                  <Text style={styles.primaryButtonText}>{busy ? 'Restoring admin…' : 'Stop impersonation'}</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.identityRow}>
              <RoleAvatar
                imageUrl={avatarUrl}
                name={[user.firstName, user.lastName].filter(Boolean).join(' ')}
                roles={user.roles}
                activeRole={user.activeRole}
                size={56}
              />
              <View style={styles.identityCopy}>
                <Text style={styles.name}>
                  {[user.firstName, user.lastName].filter(Boolean).join(' ') || 'Makazi Go account'}
                </Text>
                <Text style={styles.bodyText}>Signed in as {user.roles.join(', ') || 'account'}</Text>
              </View>
            </View>
            {user.isSubAgent ? (
              <Text style={styles.bodyText}>Sub-agent access follows your assigned permissions.</Text>
            ) : null}
            {usesOwnerIdentityStatus && ownerIdentityError ? (
              <View accessibilityRole="alert" style={styles.approvalNotice}>
                <Text style={styles.bodyText}>{ownerIdentityError}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOwnerIdentityRetry((retry) => retry + 1)}
                  style={styles.approvalContactButton}>
                  <Text style={styles.approvalContactText}>Retry identity check</Text>
                </Pressable>
              </View>
            ) : null}
            {hasProfessionalRole
              && (usesOwnerIdentityStatus
                ? ownerIdentityStatus === 'pending'
                : user.professionalApprovalStatus !== null
                  && user.professionalApprovalStatus !== 'approved') ? (
                <View accessibilityRole="alert" style={styles.approvalNotice}>
                  <Text style={styles.approvalTitle}>
                    {!usesOwnerIdentityStatus && user.professionalApprovalStatus === 'rejected'
                      ? 'Administrator review required'
                      : 'Professional profile under review'}
                  </Text>
                  <Text style={styles.bodyText}>
                    {!usesOwnerIdentityStatus && user.professionalApprovalStatus === 'rejected'
                      ? 'Some professional features remain unavailable. Contact an administrator to discuss your review.'
                      : 'You can sign in and prepare your profile. Listing management, bookings, team access, and professional messaging will unlock after approval.'}
                  </Text>
                  {user.professionalApprovalContact?.email ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        void Linking.openURL(`mailto:${user.professionalApprovalContact?.email}`)
                          .catch((linkError: unknown) => setFormError(linkError instanceof Error ? linkError.message : 'Support email could not be opened.'));
                      }}
                      style={styles.approvalContactButton}>
                      <Text style={styles.approvalContactText}>Email administrator</Text>
                    </Pressable>
                  ) : null}
                  {user.professionalApprovalContact?.whatsapp ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        void Linking.openURL(`https://wa.me/${user.professionalApprovalContact?.whatsapp}`)
                          .catch((linkError: unknown) => setFormError(linkError instanceof Error ? linkError.message : 'WhatsApp support could not be opened.'));
                      }}
                      style={styles.approvalContactButton}>
                      <Text style={styles.approvalContactText}>
                        WhatsApp support{user.professionalApprovalContact.displayPhone ? ` · ${user.professionalApprovalContact.displayPhone}` : ''}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

            <Link href="/messages" asChild>
              <Pressable accessibilityRole="button" style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Secure inbox</Text>
              </Pressable>
            </Link>
            <Link href="/notifications" asChild>
              <Pressable accessibilityRole="button" style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Notifications</Text>
              </Pressable>
            </Link>
            {!user.roles.includes('administrator') ? (
              <Link href={'/subscription-plans' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Plans, pricing &amp; current plan</Text>
                </Pressable>
              </Link>
            ) : null}

            {hasProfessionalRole ? (
              <Link href={user.activeRole === 'property_owner' ? '/owner-workspace' : '/agent'} asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>
                    {user.activeRole === 'property_owner' ? 'Open owner workspace' : user.activeRole === 'agent' ? 'Open agent workspace' : 'Open professional workspace'}
                  </Text>
                </Pressable>
              </Link>
            ) : null}
            {user.roles.includes('property_owner') && user.activeRole !== 'property_owner' ? (
              <Link href={'/owner-workspace' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Open owner workspace</Text>
                </Pressable>
              </Link>
            ) : null}
            {canManageProfessionalProfile ? (
              <Link href={'/agent-profile-edit' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>
                    {user.activeRole === 'agent' ? 'Manage agent profile' : 'Manage owner profile'}
                  </Text>
                </Pressable>
              </Link>
            ) : null}

            {user.roles.includes('tenant') ? (
              <>
                <Link href="/tenant-profile" asChild>
                  <Pressable accessibilityRole="button" style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>Manage your profile</Text>
                  </Pressable>
                </Link>
                <Link href="/account-settings" asChild>
                  <Pressable accessibilityRole="button" style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>Settings &amp; security</Text>
                  </Pressable>
                </Link>
                <Link href="/search-alerts" asChild>
                  <Pressable accessibilityRole="button" style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>Search alerts</Text>
                  </Pressable>
                </Link>
                <Link href="/saved" asChild>
                  <Pressable accessibilityRole="button" style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>Saved properties</Text>
                  </Pressable>
                </Link>
                <Link href="/bookings" asChild>
                  <Pressable accessibilityRole="button" style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>Your bookings</Text>
                  </Pressable>
                </Link>
                <Link href="/reviews" asChild>
                  <Pressable accessibilityRole="button" style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>Review completed stays</Text>
                  </Pressable>
                </Link>
              </>
            ) : null}

            {!user.roles.includes('tenant') ? (
              <Link href="/account-settings" asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Settings &amp; security</Text>
                </Pressable>
              </Link>
            ) : null}

            {user.roles.includes('administrator') ? (
              <Link href="/(tabs)/admin" asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Open admin workspace</Text>
                </Pressable>
              </Link>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={handleSignOut}
              style={[styles.secondaryButton, busy && styles.disabled]}>
              <Text style={styles.secondaryButtonText}>{busy ? 'Signing out…' : 'Sign out'}</Text>
            </Pressable>
            {formError ? <Text accessibilityRole="alert" style={styles.errorText}>{formError}</Text> : null}
          </View>
        ) : (
          <View style={styles.card}>
            {sessionError ? (
              <View accessibilityRole="alert" style={styles.notice}>
                <Text style={styles.noticeText}>{sessionError}</Text>
              </View>
            ) : null}

            {adminMode ? (
              <>
                <Text style={styles.bodyText}>
                  Existing administrator accounts should sign in with the same email or username and password used on the web. Use regular sign-in for those accounts; founder-console access uses a separate protected credential.
                </Text>
                <Text style={styles.adminAccessNotice}>
                  Founder-console credentials also require an approved network address. This app uses the same server check and cannot bypass it.
                </Text>
                <TextInput
                  accessibilityLabel="Administrator username"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setUsername}
                  onSubmitEditing={() => Keyboard.dismiss()}
                  placeholder="Administrator username"
                  placeholderTextColor="#52655a"
                  returnKeyType="done"
                  style={styles.input}
                  value={username}
                />
              </>
            ) : !recoveryOpen ? (
              <>
                <TextInput
                  accessibilityLabel="Email or username"
                  autoCapitalize="none"
                  autoComplete="username"
                  autoCorrect={false}
                  onChangeText={setLoginIdentifier}
                  onSubmitEditing={() => Keyboard.dismiss()}
                  placeholder="Email or username"
                  placeholderTextColor="#52655a"
                  returnKeyType="done"
                  style={styles.input}
                  textContentType="username"
                  value={loginIdentifier}
                />
              </>
            ) : null}
            {!recoveryOpen ? (
              <TextInput
                accessibilityLabel="Password"
                autoCapitalize="none"
                autoComplete={adminMode ? 'off' : 'current-password'}
                onSubmitEditing={() => {
                  Keyboard.dismiss();
                  void submit();
                }}
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor="#52655a"
                returnKeyType="go"
                secureTextEntry
                style={styles.input}
                textContentType="password"
                value={password}
              />
            ) : null}

            {awaitingMfa && !adminMode && !recoveryOpen ? (
              <TextInput
                accessibilityLabel="Authenticator code"
                autoCapitalize="none"
                autoComplete="one-time-code"
                keyboardType="number-pad"
                maxLength={8}
                onChangeText={setMfaCode}
                onSubmitEditing={() => {
                  Keyboard.dismiss();
                  void submit();
                }}
                placeholder="Authenticator code"
                placeholderTextColor="#52655a"
                returnKeyType="go"
                style={styles.input}
                textContentType="oneTimeCode"
                value={mfaCode}
              />
            ) : null}

            {!adminMode && !recoveryOpen ? (
              <View style={styles.rememberRow}>
                <Text style={styles.rememberText}>Keep me signed in</Text>
                <Switch
                  accessibilityLabel="Keep me signed in"
                  onValueChange={setRememberMe}
                  trackColor={{ false: '#cbd5ce', true: '#8ac5a5' }}
                  value={rememberMe}
                />
              </View>
            ) : null}

            {recoveryOpen ? (
              <View style={styles.recoveryPanel}>
                <Text style={styles.recoveryTitle}>Reset your password</Text>
                <Text style={styles.bodyText}>
                  Enter your email address and we’ll send recovery instructions if an account matches.
                </Text>
                <TextInput
                  accessibilityLabel="Recovery email address"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  keyboardType="email-address"
                  onChangeText={setRecoveryEmail}
                  placeholder="Email address"
                  placeholderTextColor="#52655a"
                  style={styles.input}
                  textContentType="emailAddress"
                  value={recoveryEmail}
                />
                {recoveryMessage ? (
                  <Text accessibilityRole="status" style={styles.successText}>
                    {recoveryMessage}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {formError ? <Text accessibilityRole="alert" style={styles.errorText}>{formError}</Text> : null}

            {recoveryOpen ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  disabled={recoveryBusy}
                  onPress={handlePasswordReset}
                  style={[styles.primaryButton, recoveryBusy && styles.disabled]}>
                  <Text style={styles.primaryButtonText}>
                    {recoveryBusy ? 'Sending…' : 'Send recovery instructions'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setRecoveryOpen(false);
                    setRecoveryMessage(null);
                    setFormError(null);
                  }}
                  style={styles.modeButton}>
                  <Text style={styles.modeButtonText}>Back to sign in</Text>
                </Pressable>
              </>
            ) : (
              <AnimatedPressable
                accessibilityRole="button"
                disabled={busy}
                onPress={submit}
                style={[styles.primaryButton, busy && styles.disabled]}>
                <Text style={styles.primaryButtonText}>
                  {busy
                    ? 'Connecting…'
                    : awaitingMfa && !adminMode
                      ? 'Verify and sign in'
                      : adminMode
                        ? 'Sign in to admin'
                        : 'Sign in'}
                </Text>
              </AnimatedPressable>
            )}

            {!adminMode && !recoveryOpen ? (
              <GoogleAuthButton
                disabled={busy}
                label="Continue with Google"
                onCode={handleGoogleCode}
                onError={setFormError}
              />
            ) : null}

            {!adminMode && !recoveryOpen ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setRecoveryEmail(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginIdentifier.trim())
                      ? loginIdentifier.trim()
                      : '');
                    setRecoveryOpen(true);
                    setRecoveryMessage(null);
                    setFormError(null);
                  }}
                  style={styles.modeButton}>
                  <Text style={styles.modeButtonText}>Forgot password?</Text>
                </Pressable>
                <View style={styles.signupRow}>
                  <Text style={styles.bodyText}>New to Makazi Go?</Text>
                  <Link
                    href={{
                      pathname: '/signup',
                      params: returnTo ? { returnTo } : undefined,
                    }}
                    asChild>
                    <Pressable accessibilityRole="button" style={styles.signupLink}>
                      <Text style={styles.modeButtonText}>Create an account</Text>
                    </Pressable>
                  </Link>
                </View>
                <Link href="/account-settings" asChild>
                  <Pressable accessibilityRole="button" style={styles.modeButton}>
                    <Text style={styles.modeButtonText}>Settings &amp; privacy</Text>
                  </Pressable>
                </Link>
              </>
            ) : null}

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setAdminMode((current) => !current);
                setFormError(null);
                setPassword('');
                setAwaitingMfa(false);
                setMfaCode('');
                setRecoveryOpen(false);
                setRecoveryMessage(null);
              }}
              style={styles.modeButton}>
              <Text style={styles.modeButtonText}>
                {adminMode ? 'Sign in with email or username' : 'Founder console access'}
              </Text>
            </Pressable>
          </View>
        )}

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f3f8f5',
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 64,
    paddingBottom: 120,
  },
  eyebrow: {
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: {
    marginTop: 8,
    marginBottom: 20,
    color: '#173222',
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
  },
  card: {
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(16,63,47,0.12)',
    backgroundColor: 'rgba(255,255,255,0.82)',
    shadowColor: '#06372b',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 7 },
    elevation: 2,
  },
  loading: {
    alignItems: 'center',
    padding: 30,
  },
  name: {
    color: '#173222',
    fontSize: 20,
    fontWeight: '800',
  },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  identityCopy: { flex: 1 },
  adminAccessNotice: { marginTop: 8, color: '#705714', fontSize: 12, lineHeight: 18 },
  bodyText: {
    marginTop: 8,
    color: '#53665b',
    fontSize: 14,
    lineHeight: 21,
  },
  notice: {
    marginBottom: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fff8e8',
  },
  noticeText: {
    color: '#705714',
    fontSize: 13,
    lineHeight: 19,
  },
  approvalNotice: {
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ead8a8',
    backgroundColor: '#fff9e9',
  },
  approvalTitle: { color: '#705714', fontSize: 14, fontWeight: '800' },
  approvalContactButton: { alignSelf: 'flex-start', marginTop: 9, paddingVertical: 5 },
  approvalContactText: { color: '#087f5b', fontSize: 13, fontWeight: '700' },
  impersonationNotice: {
    marginBottom: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fff3f0',
  },
  impersonationText: {
    color: '#8a3125',
    fontSize: 13,
    lineHeight: 19,
  },
  input: {
    minHeight: 49,
    marginTop: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dce8df',
    color: '#173222',
    backgroundColor: '#fbfdfb',
    fontSize: 15,
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  rememberText: {
    color: '#53665b',
    fontSize: 14,
  },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#ffffff',
  },
  secondaryButtonText: {
    color: '#173222',
    fontSize: 14,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.6,
  },
  modeButton: {
    alignSelf: 'center',
    marginTop: 18,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#dce8df',
    borderRadius: 999,
    backgroundColor: '#ffffff',
  },
  modeButtonText: {
    color: '#086747',
    fontSize: 14,
    fontWeight: '700',
  },
  recoveryPanel: {
    marginTop: 6,
  },
  recoveryTitle: {
    marginTop: 8,
    color: '#173222',
    fontSize: 18,
    fontWeight: '800',
  },
  successText: {
    marginTop: 12,
    color: '#155b3c',
    fontSize: 14,
    lineHeight: 21,
  },
  signupRow: {
    alignItems: 'center',
    marginTop: 12,
  },
  signupLink: {
    paddingVertical: 6,
  },
  errorText: {
    marginTop: 12,
    color: '#9a3024',
    fontSize: 13,
    lineHeight: 19,
  },
});
