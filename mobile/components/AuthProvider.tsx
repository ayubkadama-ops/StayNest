import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Alert, Platform } from 'react-native';

import {
  getCurrentUser,
  getNotificationDeviceStatus,
  signIn as apiSignIn,
  signInAdminGate as apiSignInAdminGate,
  signOut as apiSignOut,
  setActiveRole as apiSetActiveRole,
  stopAdminImpersonation as apiStopAdminImpersonation,
  type LoginResult,
  type SessionUser,
} from '@/constants/marketplaceApi';
import {
  disablePushNotifications,
  enablePushNotifications,
  hasPushProjectConfiguration,
  registerPushNotificationsIfPermitted,
} from '@/constants/pushNotifications';
import {
  addProfessionalApprovalNoticeListener,
  type ProfessionalApprovalNotice,
} from '@/constants/professionalApprovalEvents';

type AuthContextValue = {
  user: SessionUser | null;
  loading: boolean;
  error: string | null;
  pushError: string | null;
  professionalApprovalNotice: ProfessionalApprovalNotice | null;
  dismissProfessionalApprovalNotice: () => void;
  refresh: () => Promise<void>;
  switchActiveRole: (role: 'agent' | 'property_owner') => Promise<void>;
  signIn: (
    identifier: string,
    password: string,
    rememberMe: boolean,
    mfaCode?: string,
  ) => Promise<LoginResult>;
  signInAdminGate: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  stopImpersonation: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [professionalApprovalNotice, setProfessionalApprovalNotice] = useState<ProfessionalApprovalNotice | null>(null);

  useEffect(() => {
    const subscription = addProfessionalApprovalNoticeListener(setProfessionalApprovalNotice);
    return () => subscription.remove();
  }, []);
  const dismissProfessionalApprovalNotice = useCallback(() => setProfessionalApprovalNotice(null), []);

  const refreshPushRegistration = useCallback((hasUser: boolean) => {
    if (!hasUser || !hasPushProjectConfiguration()) return;
    void registerPushNotificationsIfPermitted()
      .then(() => setPushError(null))
      .catch((requestError: unknown) => {
        setPushError(requestError instanceof Error
          ? requestError.message
          : 'Push alerts could not be registered for this device.');
      });
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const currentUser = await getCurrentUser();
      setUser(currentUser);
      setError(null);
      setPushError(null);
      refreshPushRegistration(Boolean(currentUser));
    } catch (requestError: unknown) {
      setUser(null);
      setPushError(null);
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Your session could not be checked.',
      );
    } finally {
      setLoading(false);
    }
  }, [refreshPushRegistration]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (loading || !user?.id || (Platform.OS !== 'ios' && Platform.OS !== 'android')
      || !hasPushProjectConfiguration()) return undefined;

    let active = true;
    const promptKey = `makazigo.push-opt-in-prompted:${user.id}`;
    const promptForPush = async () => {
      if (await AsyncStorage.getItem(promptKey)) return;
      const permission = await Notifications.getPermissionsAsync();
      if (!active) return;
      if (permission.granted) {
        await AsyncStorage.setItem(promptKey, 'granted');
        return;
      }

      await AsyncStorage.setItem(promptKey, 'asked');
      Alert.alert(
        'Stay up to date',
        'Allow Makazi Go to notify you about new messages, booking requests, and important account updates. Notification sounds follow your phone settings.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Enable notifications',
            onPress: () => {
              void enablePushNotifications()
                .then(() => setPushError(null))
                .catch((requestError: unknown) => {
                  setPushError(requestError instanceof Error
                    ? requestError.message
                    : 'Push alerts could not be enabled for this device.');
                });
            },
          },
        ],
      );
    };

    void promptForPush().catch((requestError: unknown) => {
      setPushError(requestError instanceof Error
        ? requestError.message
        : 'Push notification permission could not be checked.');
    });
    return () => { active = false; };
  }, [loading, user?.id]);

  const signIn = useCallback(async (
    identifier: string,
    password: string,
    rememberMe: boolean,
    mfaCode?: string,
  ) => {
    const result = await apiSignIn(identifier, password, rememberMe, mfaCode);
    if (!result.mfaRequired) {
      setUser(result.user);
      setError(null);
      setPushError(null);
      refreshPushRegistration(true);
    }
    return result;
  }, [refreshPushRegistration]);

  const signInAdminGate = useCallback(async (username: string, password: string) => {
    const nextUser = await apiSignInAdminGate(username, password);
    setUser(nextUser);
    setError(null);
  }, []);

  const switchActiveRole = useCallback(async (role: 'agent' | 'property_owner') => {
    const nextUser = await apiSetActiveRole(role);
    setUser(currentUser => currentUser
      ? { ...nextUser, isImpersonating: currentUser.isImpersonating }
      : nextUser);
    setError(null);
  }, []);

  const signOut = useCallback(async () => {
    let pushCleanupError: string | null = null;
    if (hasPushProjectConfiguration()) {
      try {
        const pushStatus = await getNotificationDeviceStatus();
        if (pushStatus.enabled) await disablePushNotifications();
      } catch (requestError: unknown) {
        pushCleanupError = requestError instanceof Error
          ? requestError.message
          : 'Push alerts could not be disabled for this device.';
      }
    }
    await apiSignOut();
    setUser(null);
    setPushError(null);
    setError(pushCleanupError
      ? `Signed out, but push alerts may remain enabled on this device: ${pushCleanupError}`
      : null);
  }, []);

  const stopImpersonation = useCallback(async () => {
    await apiStopAdminImpersonation();
    await refresh();
  }, [refresh]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        error,
        pushError,
        professionalApprovalNotice,
        dismissProfessionalApprovalNotice,
        refresh,
        switchActiveRole,
        signIn,
        signInAdminGate,
        signOut,
        stopImpersonation,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
