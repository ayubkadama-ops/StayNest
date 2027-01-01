import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Href, Link, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import { useAuth } from '@/components/AuthProvider';
import AdminWorkspaceHeader from '@/components/AdminWorkspaceHeader';
import {
  createAdminAccount,
  createAdminAnnouncement,
  createAdminIpRule,
  deleteAdminIpRule,
  getAdminAnnouncements,
  getAdminAccessAccounts,
  getAdminFunnelAnalytics,
  getAdminGoogleAnalytics,
  getAdminInsights,
  getAdminMonetizationPlans,
  getAdminSubscriptions,
  getAdminSubscriptionPayments,
  getAdminSettings,
  updateAdminAccessPermissions,
  saveAdminMonetizationPlan,
  updateAdminEmailTemplate,
  updateAdminFeature,
  updateAdminSettings,
  updateAdminSubscriptionStatus,
  type AdminAccessAccount,
  type AdminAccessFeature,
  type AdminAnnouncement,
  type AdminEmailTemplate,
  type AdminGoogleAnalytics,
  type AdminFunnelAnalytics,
  type AdminInsights,
  type AdminIpRule,
  type AdminMonetizationPlan,
  type AdminSubscription,
  type AdminSubscriptionPayment,
  type AdminSettingsSnapshot,
} from '@/constants/marketplaceApi';

const settingsSections = [
  { key: 'hub', label: 'Admin menu', icon: { ios: 'square.grid.2x2.fill', android: 'dashboard', web: 'dashboard' } },
  { key: 'general', label: 'General settings', icon: { ios: 'slider.horizontal.3', android: 'tune', web: 'tune' } },
  { key: 'features', label: 'Feature controls', icon: { ios: 'switch.2', android: 'toggle_on', web: 'toggle_on' } },
  { key: 'templates', label: 'Email templates', icon: { ios: 'envelope.fill', android: 'mail', web: 'mail' } },
  { key: 'network', label: 'IP access rules', icon: { ios: 'network', android: 'lan', web: 'lan' } },
  { key: 'announcements', label: 'Announcements', icon: { ios: 'megaphone.fill', android: 'campaign', web: 'campaign' } },
  { key: 'analytics', label: 'Analytics', icon: { ios: 'chart.bar.fill', android: 'analytics', web: 'analytics' } },
  { key: 'admins', label: 'Admin accounts', icon: { ios: 'person.badge.key.fill', android: 'manage_accounts', web: 'manage_accounts' } },
  { key: 'permissions', label: 'Admin permissions', icon: { ios: 'lock.open.fill', android: 'admin_panel_settings', web: 'admin_panel_settings' } },
  { key: 'monetization', label: 'Monetization plans', icon: { ios: 'creditcard.fill', android: 'payments', web: 'payments' } },
] as const;

type SettingsSection = (typeof settingsSections)[number]['key'];

function isSettingsSection(value: string | undefined): value is SettingsSection {
  return settingsSections.some((item) => item.key === value);
}

const settingsHubGroups = [
  {
    title: 'Safety and moderation',
    shortcuts: [
      { label: 'Safety reports', icon: { ios: 'exclamationmark.bubble.fill', android: 'report', web: 'report' }, target: 'operation:reports' },
      { label: 'Post moderation', icon: { ios: 'text.bubble.fill', android: 'article', web: 'article' }, target: 'posts' },
      { label: 'Identity checks', icon: { ios: 'person.text.rectangle.fill', android: 'badge', web: 'badge' }, target: 'operation:verifications' },
    ],
  },
  {
    title: 'Roles, accounts, and security',
    shortcuts: [
      { label: 'Role permissions', icon: { ios: 'lock.open.fill', android: 'admin_panel_settings', web: 'admin_panel_settings' }, target: 'settings:permissions' },
      { label: 'Password recovery', icon: { ios: 'key.fill', android: 'key', web: 'key' }, target: 'operation:recovery' },
      { label: 'Audit log', icon: { ios: 'doc.text.magnifyingglass', android: 'manage_search', web: 'manage_search' }, target: 'operation:audit' },
      { label: 'Login security', icon: { ios: 'lock.shield.fill', android: 'security', web: 'security' }, target: 'operation:login-security' },
    ],
  },
  {
    title: 'Platform controls and growth',
    shortcuts: [
      { label: 'Settings and controls', icon: { ios: 'slider.horizontal.3', android: 'tune', web: 'tune' }, target: 'settings:general' },
      { label: 'Feature flags', icon: { ios: 'switch.2', android: 'toggle_on', web: 'toggle_on' }, target: 'settings:features' },
      { label: 'Announcements', icon: { ios: 'megaphone.fill', android: 'campaign', web: 'campaign' }, target: 'settings:announcements' },
      { label: 'Analytics', icon: { ios: 'chart.bar.fill', android: 'analytics', web: 'analytics' }, target: 'settings:analytics' },
      { label: 'Monetization plans', icon: { ios: 'creditcard.fill', android: 'payments', web: 'payments' }, target: 'settings:monetization' },
      { label: 'Bookings', icon: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' }, target: 'operation:bookings' },
    ],
  },
] as const;

const settingFields: { key: string; label: string; multiline?: boolean }[] = [
  { key: 'site_name', label: 'Site name' },
  { key: 'site_logo_url', label: 'Logo URL' },
  { key: 'contact_email', label: 'Contact email' },
  { key: 'contact_phone', label: 'Contact phone' },
  { key: 'social_facebook_url', label: 'Facebook URL' },
  { key: 'social_instagram_url', label: 'Instagram URL' },
  { key: 'social_linkedin_url', label: 'LinkedIn URL' },
  { key: 'social_tiktok_url', label: 'TikTok URL' },
  { key: 'social_whatsapp_url', label: 'WhatsApp URL' },
  { key: 'social_youtube_url', label: 'YouTube URL' },
  { key: 'timezone', label: 'Timezone' },
  { key: 'maintenance_message', label: 'Maintenance message', multiline: true },
];

export default function AdminSettingsScreen() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  const isAdministrator = Boolean(user?.roles.includes('administrator'));
  const isFounderConsole = isAdministrator && user?.id === null;
  const [section, setSection] = useState<SettingsSection>('hub');
  const [snapshot, setSnapshot] = useState<AdminSettingsSnapshot | null>(null);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [settingValues, setSettingValues] = useState<Record<string, string>>({});
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (isSettingsSection(requestedSection)) setSection(requestedSection);
    else setSection('hub');
  }, [requestedSection]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([getAdminSettings(), getAdminAnnouncements()])
      .then(([settings, noticeList]) => {
        if (!active) return;
        setSnapshot(settings);
        setAnnouncements(noticeList);
        setSettingValues(settings.settings);
        setMaintenanceMode(settings.settings.maintenance_mode === '1');
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Administrator settings could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  const refresh = () => setRefreshKey((key) => key + 1);
  const notifySaved = (message: string) => {
    setSaved(message);
    setError(null);
  };
  const run = async (label: string, operation: () => Promise<void>) => {
    setSaved(null);
    setError(null);
    try {
      await operation();
      notifySaved(label);
      refresh();
      return true;
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The administrator change could not be saved.');
      return false;
    }
  };

  if (authLoading || loading && !snapshot) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Loading administrator settings…</Text>
        </View>
      </SafeAreaView>
    );
  }
  if (!isAdministrator) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.title}>Administrator access required</Text>
          <Text style={styles.bodyText}>Sign in with an administrator account to open settings.</Text>
          <Link href="/(tabs)/account" asChild>
            <Pressable accessibilityRole="button" style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Open account sign-in</Text>
            </Pressable>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AdminWorkspaceHeader />
        <Text style={styles.eyebrow}>ADMIN WORKSPACE</Text>
        <Text accessibilityRole="header" style={styles.title}>Settings and controls</Text>
        <Text style={styles.bodyText}>
          These controls update shared server settings. Restricted actions remain enforced by the API even if a control is visible.
        </Text>
        {error ? <ErrorPanel message={error} onRetry={refresh} /> : null}
        {saved ? <Text accessibilityRole="status" style={styles.successText}>{saved}</Text> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionRow}>
          {settingsSections.map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: section === item.key }}
              key={item.key}
              onPress={() => setSection(item.key)}
              style={[styles.sectionChip, section === item.key && styles.sectionChipSelected]}>
              <SymbolView
                name={item.icon}
                size={18}
                tintColor={section === item.key ? '#fff' : '#53665b'}
              />
            </Pressable>
          ))}
        </ScrollView>
        {section === 'hub' ? (
          <SettingsHub
            onOpen={(target) => {
              if (target.startsWith('operation:')) {
                router.push(`/admin-operations?section=${target.slice('operation:'.length)}` as Href);
              } else if (target === 'posts') {
                router.push('/admin-posts');
              } else if (target.startsWith('settings:')) {
                const nextSection = target.slice('settings:'.length);
                if (isSettingsSection(nextSection)) setSection(nextSection);
              }
            }}
          />
        ) : null}
        {section === 'general' ? (
          <GeneralSettings
            values={settingValues}
            maintenanceMode={maintenanceMode}
            onChange={(key, value) => setSettingValues((previous) => ({ ...previous, [key]: value }))}
            onMaintenanceChange={setMaintenanceMode}
            onSave={() => {
              const saveSettings = () => {
                const settings: Record<string, string | boolean> = { ...settingValues, maintenance_mode: maintenanceMode };
                void run('General settings saved.', () => updateAdminSettings(settings));
              };
              if (maintenanceMode && snapshot?.settings.maintenance_mode !== '1') {
                Alert.alert(
                  'Enable maintenance mode?',
                  'This will make the app unavailable to regular users until you turn maintenance mode off. Administrator tools will remain accessible.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Enable maintenance', style: 'destructive', onPress: saveSettings },
                  ],
                );
                return;
              }
              saveSettings();
            }}
          />
        ) : null}
        {section === 'features' ? (
          <FeatureSettings
            features={snapshot?.features || []}
            onToggle={(key, enabled) => { void run('Feature flag updated.', () => updateAdminFeature(key, enabled)); }}
          />
        ) : null}
        {section === 'templates' ? (
          <TemplateSettings
            templates={snapshot?.templates || []}
            onSave={(template) => run('Email template saved.', () => updateAdminEmailTemplate(template.key, template.subject, template.body))}
          />
        ) : null}
        {section === 'network' ? (
          <NetworkSettings
            rules={snapshot?.rules || []}
            onCreate={(input) => run('IP access rule added.', () => createAdminIpRule(input))}
            onDelete={(rule) => {
              Alert.alert('Remove IP rule?', `${rule.type} ${rule.cidr} will be deleted from the administrator access list.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => { void run('IP access rule removed.', () => deleteAdminIpRule(rule.id)); } },
              ]);
            }}
          />
        ) : null}
        {section === 'announcements' ? (
          <AnnouncementSettings
            announcements={announcements}
            onCreate={(input) => run('Announcement submitted.', () => createAdminAnnouncement(input))}
          />
        ) : null}
        {section === 'analytics' ? <AnalyticsSettings /> : null}
        {section === 'admins' ? (
          <AdminAccountSettings founder={isFounderConsole} onCreate={async (input) => {
            const id = await createAdminAccount(input);
            notifySaved(`Administrator account #${id} created.`);
            refresh();
          }} />
        ) : null}
        {section === 'permissions' ? <AdminAccessSettings founder={isFounderConsole} /> : null}
        {section === 'monetization' ? (
          <MonetizationSettings
            onSave={(input) => run('Monetization plan saved.', () => saveAdminMonetizationPlan(input))}
          />
        ) : null}
        <Pressable accessibilityRole="button" onPress={refresh} style={styles.refreshButton}>
          <Text style={styles.refreshText}>{loading ? 'Refreshing…' : 'Refresh settings'}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function SettingsHub({ onOpen }: { onOpen: (target: string) => void }) {
  return (
    <View style={styles.hubContent}>
      <Text style={styles.bodyText}>Choose a tool. Related safety, access, and platform controls are grouped together.</Text>
      {settingsHubGroups.map((group) => (
        <View key={group.title} style={styles.hubGroup}>
          <Text style={styles.hubTitle}>{group.title}</Text>
          <View style={styles.hubGrid}>
            {group.shortcuts.map((shortcut) => (
              <Pressable
                accessibilityHint={`Open ${shortcut.label}`}
                accessibilityLabel={shortcut.label}
                accessibilityRole="button"
                key={shortcut.label}
                onPress={() => onOpen(shortcut.target)}
                style={styles.hubButton}>
                <SymbolView name={shortcut.icon} size={22} tintColor="#087f5b" />
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function GeneralSettings({
  values,
  maintenanceMode,
  onChange,
  onMaintenanceChange,
  onSave,
}: {
  values: Record<string, string>;
  maintenanceMode: boolean;
  onChange: (key: string, value: string) => void;
  onMaintenanceChange: (value: boolean) => void;
  onSave: () => void;
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Site configuration</Text>
      {settingFields.map((field) => (
        <View key={field.key} style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{field.label}</Text>
          <TextInput
            accessibilityLabel={field.label}
            autoCapitalize="none"
            maxLength={field.multiline ? 5000 : 500}
            multiline={field.multiline}
            onChangeText={(value) => onChange(field.key, value)}
            placeholder={field.label}
            placeholderTextColor="#68796f"
            style={[styles.input, field.multiline && styles.multilineInput]}
            value={values[field.key] || ''}
          />
        </View>
      ))}
      <View style={styles.switchRow}>
        <View style={styles.switchCopy}>
          <Text style={styles.fieldLabel}>Maintenance mode</Text>
          <Text style={styles.bodyText}>When enabled, regular users cannot access the app. Administrator tools remain available.</Text>
        </View>
        <Switch onValueChange={onMaintenanceChange} value={maintenanceMode} />
      </View>
      <PrimaryButton label="Save site settings" onPress={onSave} />
    </View>
  );
}

function FeatureSettings({
  features,
  onToggle,
}: {
  features: AdminSettingsSnapshot['features'];
  onToggle: (key: string, enabled: boolean) => void;
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Feature flags</Text>
      <Text style={styles.bodyText}>Switches are persisted by the API and may control availability across web and mobile.</Text>
      {features.length === 0 ? <Text style={styles.emptyText}>No feature flags are configured.</Text> : null}
      {features.map((feature) => (
        <View key={feature.key} style={styles.controlRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.fieldLabel}>{feature.key.replaceAll('_', ' ')}</Text>
            {feature.description ? <Text style={styles.bodyText}>{feature.description}</Text> : null}
          </View>
          <Switch value={feature.enabled} onValueChange={(enabled) => onToggle(feature.key, enabled)} />
        </View>
      ))}
    </View>
  );
}

function TemplateSettings({
  templates,
  onSave,
}: {
  templates: AdminEmailTemplate[];
  onSave: (template: AdminEmailTemplate) => Promise<boolean>;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = templates.find((template) => template.key === selectedKey);
  const select = (template: AdminEmailTemplate) => {
    setSelectedKey(template.key);
    setSubject(template.subject);
    setBody(template.body);
  };
  const save = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await onSave({ ...selected, subject, body });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Email templates</Text>
      {templates.length === 0 ? <Text style={styles.emptyText}>No email templates are configured.</Text> : null}
      {templates.map((template) => (
        <Pressable key={template.key} onPress={() => select(template)} style={styles.templateRow}>
          <Text style={styles.fieldLabel}>{template.key}</Text>
          <Text style={styles.bodyText}>{template.subject}</Text>
        </Pressable>
      ))}
      {selected ? (
        <View style={styles.templateEditor}>
          <Text style={styles.fieldLabel}>Editing {selected.key}</Text>
          <TextInput accessibilityLabel="Email subject" onChangeText={setSubject} style={styles.input} value={subject} />
          <TextInput
            accessibilityLabel="Email body"
            multiline
            onChangeText={setBody}
            style={[styles.input, styles.multilineInput]}
            value={body}
          />
          <PrimaryButton disabled={busy} label={busy ? 'Saving…' : 'Save template'} onPress={() => { void save(); }} />
        </View>
      ) : null}
    </View>
  );
}

function NetworkSettings({
  rules,
  onCreate,
  onDelete,
}: {
  rules: AdminIpRule[];
  onCreate: (input: { type: 'allow' | 'deny'; cidr: string; label: string }) => Promise<boolean>;
  onDelete: (rule: AdminIpRule) => void;
}) {
  const [type, setType] = useState<'allow' | 'deny'>('allow');
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Administrator IP rules</Text>
      <Text style={styles.bodyText}>Network rules affect server authorization. Confirm the current network before changing an allow rule.</Text>
      <View style={styles.actionRow}>
        <Pill label="Allow" selected={type === 'allow'} onPress={() => setType('allow')} />
        <Pill label="Deny" selected={type === 'deny'} onPress={() => setType('deny')} />
      </View>
      <TextInput accessibilityLabel="IP address or CIDR" autoCapitalize="none" onChangeText={setCidr} placeholder="IP address or CIDR range" style={styles.input} value={cidr} />
      <TextInput accessibilityLabel="Rule label" maxLength={120} onChangeText={setLabel} placeholder="Label (optional)" style={styles.input} value={label} />
      {formError ? <Text accessibilityRole="alert" style={styles.errorText}>{formError}</Text> : null}
      <PrimaryButton label="Add IP rule" onPress={() => {
        if (!cidr.trim()) {
          setFormError('Enter an IP address or CIDR range.');
          return;
        }
        setFormError(null);
        void onCreate({ type, cidr, label }).then((success) => {
          if (success) {
            setCidr('');
            setLabel('');
            setFormError(null);
          }
        });
      }} />
      <Text style={styles.sectionTitle}>Existing rules</Text>
      {rules.length === 0 ? <Text style={styles.emptyText}>No IP rules are configured.</Text> : null}
      {rules.map((rule) => (
        <View key={rule.id} style={styles.ruleRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.fieldLabel}>{rule.type.toUpperCase()} · {rule.cidr}</Text>
            {rule.label ? <Text style={styles.bodyText}>{rule.label}</Text> : null}
          </View>
          <ActionPill label="Remove" destructive onPress={() => onDelete(rule)} />
        </View>
      ))}
    </View>
  );
}

function AnnouncementSettings({
  announcements,
  onCreate,
}: {
  announcements: AdminAnnouncement[];
  onCreate: (input: {
    title: string;
    body: string;
    audience: 'all' | 'tenants' | 'agents' | 'administrators';
    publishNow: boolean;
    scheduledFor?: string;
  }) => Promise<boolean>;
}) {
  const audiences = ['all', 'tenants', 'agents', 'administrators'] as const;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<(typeof audiences)[number]>('all');
  const [publishNow, setPublishNow] = useState(true);
  const [scheduledFor, setScheduledFor] = useState('');
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const submit = async () => {
    if (!title.trim() || !body.trim()) {
      setFormError('Enter both an announcement title and message.');
      return;
    }
    if (!publishNow && !scheduledFor.trim()) {
      setScheduleError('Enter the date and time for this announcement.');
      return;
    }
    if (!publishNow && Number.isNaN(Date.parse(scheduledFor.trim()))) {
      setScheduleError('Enter a valid date and time, such as 2026-12-05T12:00:00Z.');
      return;
    }
    if (!publishNow && Date.parse(scheduledFor.trim()) <= Date.now()) {
      setScheduleError('Choose a future date and time for a scheduled announcement.');
      return;
    }
    setScheduleError(null);
    setFormError(null);
    const success = await onCreate({
      title: title.trim(),
      body: body.trim(),
      audience,
      publishNow,
      ...(!publishNow && scheduledFor.trim() ? { scheduledFor: scheduledFor.trim() } : {}),
    });
    if (success) {
      setTitle('');
      setBody('');
      setScheduledFor('');
      setScheduleError(null);
      setFormError(null);
    }
  };
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Announcements</Text>
      <TextInput accessibilityLabel="Announcement title" maxLength={180} onChangeText={setTitle} placeholder="Title" style={styles.input} value={title} />
      <TextInput accessibilityLabel="Announcement message" multiline maxLength={5000} onChangeText={setBody} placeholder="Message" style={[styles.input, styles.multilineInput]} value={body} />
      <Text style={styles.fieldLabel}>Audience</Text>
      <View style={styles.actionRow}>
        {audiences.map((item) => <Pill key={item} label={item} selected={audience === item} onPress={() => setAudience(item)} />)}
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.fieldLabel}>Publish immediately</Text>
        <Switch value={publishNow} onValueChange={setPublishNow} />
      </View>
      {!publishNow ? (
        <TextInput
          accessibilityLabel="Announcement scheduled time"
          autoCapitalize="none"
          onChangeText={(value) => {
            setScheduledFor(value);
            setScheduleError(null);
          }}
          placeholder="Schedule date/time (ISO format)"
          style={styles.input}
          value={scheduledFor}
        />
      ) : null}
      {scheduleError ? <Text accessibilityRole="alert" style={styles.errorText}>{scheduleError}</Text> : null}
      {formError ? <Text accessibilityRole="alert" style={styles.errorText}>{formError}</Text> : null}
      <PrimaryButton label={publishNow ? 'Publish announcement' : 'Schedule announcement'} onPress={() => { void submit(); }} />
      <Text style={styles.sectionTitle}>Recent announcements</Text>
      {announcements.length === 0 ? <Text style={styles.emptyText}>No announcements yet.</Text> : null}
      {announcements.map((announcement) => (
        <View key={announcement.id} style={styles.templateRow}>
          <Text style={styles.fieldLabel}>{announcement.title}</Text>
          <Text style={styles.bodyText}>{announcement.status} · {announcement.audience}</Text>
          {announcement.publishedAt || announcement.scheduledFor
            ? <Text style={styles.bodyText}>{announcement.publishedAt || announcement.scheduledFor}</Text>
            : null}
        </View>
      ))}
    </View>
  );
}

function AnalyticsSettings() {
  const [insights, setInsights] = useState<AdminInsights | null>(null);
  const [analytics, setAnalytics] = useState<AdminGoogleAnalytics | null>(null);
  const [funnel, setFunnel] = useState<AdminFunnelAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([getAdminInsights(), getAdminGoogleAnalytics(), getAdminFunnelAnalytics()])
      .then(([insightData, analyticsData, funnelData]) => {
        if (active) {
          setInsights(insightData);
          setAnalytics(analyticsData);
          setFunnel(funnelData);
        }
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Analytics could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Analytics and operational insights</Text>
      {error ? <ErrorPanel message={error} onRetry={() => setRefreshKey((key) => key + 1)} /> : null}
      {loading ? <ActivityIndicator color="#087f5b" /> : null}
      {insights ? (
        <View style={styles.metricsGrid}>
          <Metric label="New accounts today" value={insights.summary.newUsersToday} />
          <Metric label="New accounts · 30 days" value={insights.summary.newUsers30Days} />
          <Metric label="Bookings · 30 days" value={insights.summary.bookings30Days} />
          <Metric label="Published listings" value={insights.summary.publishedListings} />
        </View>
      ) : null}
      {insights?.security.length ? (
        <>
          <Text style={styles.fieldLabel}>Security events · last hour</Text>
          {insights.security.map((item) => (
            <Text key={item.eventType} style={styles.bodyText}>{item.eventType.replaceAll('_', ' ')}: {item.count}</Text>
          ))}
        </>
      ) : null}
      {funnel ? (
        <>
          <Text style={styles.sectionTitle}>Consent-based booking funnel · {funnel.days} days</Text>
          <Text style={styles.bodyText}>Anonymous daily totals only; no account or listing identifiers are stored.</Text>
          <View style={styles.metricsGrid}>
            <Metric label="Searches" value={funnel.totals.search} />
            <Metric label="Listing views" value={funnel.totals.listing_view} />
            <Metric label="Booking starts" value={funnel.totals.booking_start} />
            <Metric label="Requests submitted" value={funnel.totals.booking_request} />
          </View>
        </>
      ) : null}
      {analytics?.available ? (
        <>
          <Text style={styles.sectionTitle}>Google Analytics</Text>
          <View style={styles.metricsGrid}>
            <Metric label="Active users · 7 days" value={analytics.activeUsers7 ?? 0} />
            <Metric label="Active users · 30 days" value={analytics.activeUsers30 ?? 0} />
            <Metric label="Page views · 7 days" value={analytics.pageViews7 ?? 0} />
          </View>
          {analytics.topPages.map((item) => <Text key={item.page} style={styles.bodyText}>{item.page}: {item.views} views</Text>)}
          {analytics.trafficSources.map((item) => <Text key={item.source} style={styles.bodyText}>{item.source}: {item.sessions} sessions</Text>)}
        </>
      ) : analytics?.error ? (
        <View accessibilityRole="alert" style={styles.notice}>
          <Text style={styles.bodyText}>{analytics.error}</Text>
        </View>
      ) : null}
    </View>
  );
}

function AdminAccountSettings({
  founder,
  onCreate,
}: {
  founder: boolean;
  onCreate: (input: {
    username: string;
    email: string;
    firstName: string;
    lastName: string;
    password: string;
    confirmationPassword: string;
  }) => Promise<void>;
}) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmationPassword, setConfirmationPassword] = useState('');
  const [founderPassword, setFounderPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!founder) {
    return (
      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Administrator accounts</Text>
        <Text style={styles.bodyText}>Creating administrator accounts is restricted to the protected founder-console session.</Text>
      </View>
    );
  }
  const submit = async () => {
    setError(null);
    if (password !== confirmationPassword) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await onCreate({ username, email, firstName, lastName, password, confirmationPassword: founderPassword });
      setUsername('');
      setEmail('');
      setFirstName('');
      setLastName('');
      setPassword('');
      setConfirmationPassword('');
      setFounderPassword('');
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Administrator account could not be created.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Create administrator account</Text>
      <Text style={styles.bodyText}>Founder confirmation is checked by the server. Use a unique login and a strong password.</Text>
      <TextInput accessibilityLabel="Admin username" autoCapitalize="none" maxLength={120} onChangeText={setUsername} placeholder="Username" style={styles.input} value={username} />
      <TextInput accessibilityLabel="Admin email" autoCapitalize="none" keyboardType="email-address" onChangeText={setEmail} placeholder="Email" style={styles.input} value={email} />
      <TextInput accessibilityLabel="Admin first name" maxLength={80} onChangeText={setFirstName} placeholder="First name" style={styles.input} value={firstName} />
      <TextInput accessibilityLabel="Admin last name" maxLength={80} onChangeText={setLastName} placeholder="Last name" style={styles.input} value={lastName} />
      <TextInput accessibilityLabel="New admin password" autoCapitalize="none" secureTextEntry onChangeText={setPassword} placeholder="Strong password" style={styles.input} value={password} />
      <TextInput accessibilityLabel="Confirm new admin password" autoCapitalize="none" secureTextEntry onChangeText={setConfirmationPassword} placeholder="Confirm password" style={styles.input} value={confirmationPassword} />
      <TextInput accessibilityLabel="Founder password confirmation" autoCapitalize="none" secureTextEntry onChangeText={setFounderPassword} placeholder="Current founder password" style={styles.input} value={founderPassword} />
      {error ? <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text> : null}
      <PrimaryButton disabled={busy} label={busy ? 'Creating…' : 'Create administrator'} onPress={() => { void submit(); }} />
    </View>
  );
}

function AdminAccessSettings({ founder }: { founder: boolean }) {
  const [accounts, setAccounts] = useState<AdminAccessAccount[]>([]);
  const [features, setFeatures] = useState<AdminAccessFeature[]>([]);
  const [selections, setSelections] = useState<Record<number, AdminAccessFeature[]>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!founder) {
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    setError(null);
    void getAdminAccessAccounts()
      .then((result) => {
        if (!active) return;
        setAccounts(result.admins);
        setFeatures(result.features);
        setSelections(Object.fromEntries(result.admins.map((account) => [
          account.id,
          account.hasAccessProfile ? account.permissions : result.features,
        ])));
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Administrator access profiles could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [founder, refreshKey]);

  const refresh = () => setRefreshKey((key) => key + 1);
  const toggle = (adminId: number, feature: AdminAccessFeature) => {
    setSelections((previous) => {
      const current = previous[adminId] || [];
      return {
        ...previous,
        [adminId]: current.includes(feature)
          ? current.filter((value) => value !== feature)
          : [...current, feature],
      };
    });
  };
  const save = async (account: AdminAccessAccount) => {
    setBusyId(account.id);
    setError(null);
    try {
      const permissions = selections[account.id] || [];
      await updateAdminAccessPermissions(account.id, permissions);
      setAccounts((previous) => previous.map((item) => item.id === account.id
        ? { ...item, hasAccessProfile: true, permissions }
        : item));
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Administrator permissions could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  if (!founder) {
    return (
      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Delegated administrator permissions</Text>
        <Text style={styles.bodyText}>Only the founder console can view or change administrator feature grants.</Text>
      </View>
    );
  }
  return (
    <View>
      <Text style={styles.sectionTitle}>Delegated administrator permissions</Text>
      <Text style={styles.bodyText}>Permissions are enforced by the API. Legacy accounts without an access profile currently have full access until saved here.</Text>
      <ActionPill label="Refresh permissions" onPress={refresh} />
      {error ? <ErrorPanel message={error} onRetry={refresh} /> : null}
      {loading ? <ActivityIndicator color="#087f5b" /> : null}
      {!loading && accounts.length === 0 && !error ? <Text style={styles.emptyText}>No administrator accounts found.</Text> : null}
      {accounts.map((account) => {
        const selected = selections[account.id] || [];
        return (
          <View key={account.id} style={styles.panel}>
            <Text style={styles.fieldLabel}>{account.name}</Text>
            <Text style={styles.bodyText}>{account.username} · {account.email} · {account.status}</Text>
            <Text style={styles.bodyText}>{account.mfaEnabled ? 'MFA enabled' : 'MFA not enabled'}{account.hasAccessProfile ? '' : ' · legacy full access'}</Text>
            <View style={styles.actionRow}>
              <ActionPill label="Select all" onPress={() => setSelections((previous) => ({ ...previous, [account.id]: features }))} />
              <ActionPill label="Select none" onPress={() => setSelections((previous) => ({ ...previous, [account.id]: [] }))} />
            </View>
            <View style={styles.permissionGrid}>
              {features.map((feature) => {
                const checked = selected.includes(feature);
                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    key={feature}
                    onPress={() => toggle(account.id, feature)}
                    style={[styles.permissionOption, checked && styles.permissionOptionSelected]}>
                    <Text style={[styles.permissionOptionText, checked && styles.permissionOptionTextSelected]}>
                      {checked ? '✓ ' : ''}{feature.replaceAll('_', ' ')}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <PrimaryButton
              disabled={busyId === account.id}
              label={busyId === account.id ? 'Saving…' : 'Save permissions'}
              onPress={() => { void save(account); }}
            />
          </View>
        );
      })}
    </View>
  );
}

function MonetizationSettings({
  onSave,
}: {
  onSave: (input: {
    id?: number;
    key: string;
    name: string;
    audience: AdminMonetizationPlan['audience'];
    description: string;
    priceAmount: string;
    currency: string;
    billingInterval: AdminMonetizationPlan['billingInterval'];
    features: Record<string, unknown>;
    enabled: boolean;
  }) => Promise<boolean>;
}) {
  const [plans, setPlans] = useState<AdminMonetizationPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<AdminSubscription[]>([]);
  const [payments, setPayments] = useState<AdminSubscriptionPayment[]>([]);
  const [historySubscriptionId, setHistorySubscriptionId] = useState<number | null>(null);
  const [busySubscriptionId, setBusySubscriptionId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | undefined>();
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<AdminMonetizationPlan['audience']>('agents');
  const [description, setDescription] = useState('');
  const [priceAmount, setPriceAmount] = useState('0');
  const [currency, setCurrency] = useState('TZS');
  const [billingInterval, setBillingInterval] = useState<AdminMonetizationPlan['billingInterval']>('monthly');
  const [featuresJson, setFeaturesJson] = useState('{}');
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([getAdminMonetizationPlans(), getAdminSubscriptions()])
      .then(([planResult, subscriptionResult]) => {
        if (active) {
          setPlans(planResult);
          setSubscriptions(subscriptionResult);
        }
      })
      .catch((requestError: unknown) => {
        if (active) setFormError(requestError instanceof Error ? requestError.message : 'Monetization plans could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  const reset = () => {
    setEditingId(undefined);
    setKey('');
    setName('');
    setAudience('agents');
    setDescription('');
    setPriceAmount('0');
    setCurrency('TZS');
    setBillingInterval('monthly');
    setFeaturesJson('{}');
    setEnabled(false);
    setFormError(null);
  };
  const edit = (plan: AdminMonetizationPlan) => {
    setEditingId(plan.id);
    setKey(plan.key);
    setName(plan.name);
    setAudience(plan.audience);
    setDescription(plan.description);
    setPriceAmount(plan.priceAmount);
    setCurrency(plan.currency);
    setBillingInterval(plan.billingInterval);
    setFeaturesJson(JSON.stringify(plan.features, null, 2));
    setEnabled(plan.enabled);
    setFormError(null);
  };
  const save = async () => {
    let features: unknown;
    try {
      features = JSON.parse(featuresJson);
    } catch {
      setFormError('Plan features must be valid JSON.');
      return;
    }
    if (!features || typeof features !== 'object' || Array.isArray(features)) {
      setFormError('Plan features must be a JSON object.');
      return;
    }
    setFormError(null);
    const success = await onSave({
      ...(editingId ? { id: editingId } : {}),
      key,
      name,
      audience,
      description,
      priceAmount,
      currency,
      billingInterval,
      features: features as Record<string, unknown>,
      enabled,
    });
    if (success) {
      reset();
      setRefreshKey((value) => value + 1);
    }
  };
  const loadPaymentHistory = async (subscriptionId: number) => {
    setHistorySubscriptionId(subscriptionId);
    setFormError(null);
    try {
      setPayments(await getAdminSubscriptionPayments(subscriptionId));
    } catch (requestError) {
      setFormError(requestError instanceof Error ? requestError.message : 'Payment history could not be loaded.');
    }
  };
  const setSubscriptionStatus = async (subscription: AdminSubscription, status: 'active' | 'cancelled' | 'expired') => {
    setBusySubscriptionId(subscription.id);
    setFormError(null);
    try {
      await updateAdminSubscriptionStatus(subscription.id, status);
      setRefreshKey((value) => value + 1);
      if (historySubscriptionId === subscription.id) await loadPaymentHistory(subscription.id);
    } catch (requestError) {
      setFormError(requestError instanceof Error ? requestError.message : 'Subscription status could not be updated.');
    } finally {
      setBusySubscriptionId(null);
    }
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Monetization plans</Text>
      <Text style={styles.bodyText}>Edit tenant and owner plan prices and feature limits. Paid subscriptions activate only after verified payment.</Text>
      {loading ? <ActivityIndicator color="#087f5b" /> : null}
      {plans.length === 0 && !loading ? <Text style={styles.emptyText}>No plans are configured.</Text> : null}
      {plans.map((plan) => (
        <Pressable key={plan.id} onPress={() => edit(plan)} style={styles.templateRow}>
          <Text style={styles.fieldLabel}>{plan.name} · {plan.enabled ? 'enabled' : 'disabled'}</Text>
          <Text style={styles.bodyText}>{plan.key} · {plan.audience} · {plan.currency} {plan.priceAmount} / {plan.billingInterval}</Text>
          <Text style={styles.bodyText}>{plan.description}</Text>
        </Pressable>
      ))}
      <Text style={styles.sectionTitle}>Subscribers and payment history</Text>
      {subscriptions.length === 0 && !loading ? <Text style={styles.emptyText}>No subscriptions have been created.</Text> : null}
      {subscriptions.map((subscription) => {
        const name = [subscription.firstName, subscription.lastName].filter(Boolean).join(' ') || subscription.email;
        const canManage = subscription.status !== 'pending_payment';
        return (
          <View key={subscription.id} style={styles.templateRow}>
            <Text style={styles.fieldLabel}>{name} · {subscription.audience} · {subscription.status.replace(/_/g, ' ')}</Text>
            <Text style={styles.bodyText}>{subscription.email} · {subscription.planName} · {subscription.currency} {subscription.amount.toLocaleString()} / {subscription.billingInterval}</Text>
            <Text style={styles.bodyText}>User #{subscription.userId} · {subscription.paymentCount} payment attempt(s){subscription.expiresAt ? ` · expires ${subscription.expiresAt.slice(0, 10)}` : ''}</Text>
            <Text style={styles.bodyText}>Feature snapshot: {JSON.stringify(subscription.features)}</Text>
            <View style={styles.actionRow}>
              <ActionPill label="Payment history" onPress={() => { void loadPaymentHistory(subscription.id); }} />
              {canManage && subscription.status !== 'active' ? (
                <ActionPill label={busySubscriptionId === subscription.id ? 'Updating…' : 'Activate'} onPress={() => { void setSubscriptionStatus(subscription, 'active'); }} />
              ) : null}
              {canManage && subscription.status !== 'cancelled' ? (
                <ActionPill label={busySubscriptionId === subscription.id ? 'Updating…' : 'Cancel'} destructive onPress={() => { void setSubscriptionStatus(subscription, 'cancelled'); }} />
              ) : null}
              {canManage && subscription.status !== 'expired' ? (
                <ActionPill label={busySubscriptionId === subscription.id ? 'Updating…' : 'Expire'} onPress={() => { void setSubscriptionStatus(subscription, 'expired'); }} />
              ) : null}
            </View>
            {historySubscriptionId === subscription.id ? (
              <View style={styles.templateEditor}>
                <Text style={styles.fieldLabel}>Payment attempts</Text>
                {payments.length ? payments.map((payment) => (
                  <Text key={payment.id} style={styles.bodyText}>
                    {payment.status} · {payment.provider} · {payment.method || 'method unavailable'} · {payment.currency} {payment.amount.toLocaleString()} · {payment.orderId}{payment.reference ? ` · ${payment.reference}` : ''}
                  </Text>
                )) : <Text style={styles.bodyText}>No payment attempts recorded.</Text>}
              </View>
            ) : null}
          </View>
        );
      })}
      <View style={styles.templateEditor}>
        <Text style={styles.sectionTitle}>{editingId ? `Edit plan #${editingId}` : 'Create plan'}</Text>
        <TextInput accessibilityLabel="Plan key" autoCapitalize="none" maxLength={60} onChangeText={setKey} placeholder="plan_key" style={styles.input} value={key} />
        <TextInput accessibilityLabel="Plan name" maxLength={100} onChangeText={setName} placeholder="Plan name" style={styles.input} value={name} />
        <Text style={styles.fieldLabel}>Audience</Text>
        <View style={styles.actionRow}>
          {(['tenants', 'owners', 'agents', 'agencies', 'developers'] as const).map((value) => (
            <Pill key={value} label={value} selected={audience === value} onPress={() => setAudience(value)} />
          ))}
        </View>
        <TextInput accessibilityLabel="Plan description" maxLength={1000} multiline onChangeText={setDescription} placeholder="Plan description" style={[styles.input, styles.multilineInput]} value={description} />
        <TextInput accessibilityLabel="Plan price" keyboardType="decimal-pad" onChangeText={setPriceAmount} placeholder="Price" style={styles.input} value={priceAmount} />
        <TextInput accessibilityLabel="Plan currency" autoCapitalize="characters" maxLength={3} onChangeText={setCurrency} placeholder="TZS" style={styles.input} value={currency} />
        <Text style={styles.fieldLabel}>Billing interval</Text>
        <View style={styles.actionRow}>
          {(['monthly', 'yearly', 'one_time'] as const).map((value) => (
            <Pill key={value} label={value.replace('_', ' ')} selected={billingInterval === value} onPress={() => setBillingInterval(value)} />
          ))}
        </View>
        <TextInput accessibilityLabel="Plan features JSON" autoCapitalize="none" multiline onChangeText={setFeaturesJson} style={[styles.input, styles.multilineInput]} value={featuresJson} />
        <View style={styles.switchRow}>
          <Text style={styles.fieldLabel}>Plan enabled</Text>
          <Switch onValueChange={setEnabled} value={enabled} />
        </View>
        {formError ? <Text accessibilityRole="alert" style={styles.errorText}>{formError}</Text> : null}
        <View style={styles.actionRow}>
          <PrimaryButton label={editingId ? 'Save plan' : 'Create plan'} onPress={() => { void save(); }} />
          {editingId ? <ActionPill label="New plan" onPress={reset} /> : null}
        </View>
      </View>
    </View>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricValue}>{value.toLocaleString()}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function Pill({ label, selected = false, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.pill, selected && styles.pillSelected]}>
      <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function ActionPill({ label, destructive = false, onPress }: { label: string; destructive?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.pill, destructive && styles.destructivePill]}>
      <Text style={[styles.pillText, destructive && styles.destructiveText]}>{label}</Text>
    </Pressable>
  );
}

function PrimaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.primaryButton, disabled && styles.disabled]}>
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View accessibilityRole="alert" style={styles.errorPanel}>
      <Text style={styles.errorText}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { paddingHorizontal: 18, paddingTop: 64, paddingBottom: 120 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 8, color: '#173222', fontSize: 28, lineHeight: 34, fontWeight: '800' },
  sectionTitle: { marginTop: 18, marginBottom: 8, color: '#173222', fontSize: 17, fontWeight: '800' },
  bodyText: { marginTop: 5, color: '#53665b', fontSize: 12, lineHeight: 18 },
  sectionRow: { gap: 7, paddingVertical: 14 },
  sectionChip: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  sectionChipSelected: { borderColor: '#087f5b', backgroundColor: '#087f5b' },
  hubContent: { gap: 8 },
  hubGroup: { marginTop: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  hubTitle: { marginBottom: 12, color: '#173222', fontSize: 15, fontWeight: '800' },
  hubGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  hubButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 15, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#f7faf8' },
  panel: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  fieldGroup: { marginTop: 10 },
  fieldLabel: { color: '#173222', fontSize: 12, fontWeight: '800' },
  input: { minHeight: 42, marginTop: 7, borderWidth: 1, borderColor: '#dce8df', borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9, color: '#173222', backgroundColor: '#fff' },
  multilineInput: { minHeight: 100, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 14, paddingVertical: 8 },
  switchCopy: { flex: 1 },
  controlRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#edf2ee' },
  primaryButton: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 999, backgroundColor: '#087f5b' },
  primaryButtonText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  templateRow: { marginTop: 9, padding: 12, borderRadius: 12, backgroundColor: '#f5f8f6' },
  templateEditor: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#dce8df' },
  permissionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 },
  permissionOption: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  permissionOptionSelected: { borderColor: '#087f5b', backgroundColor: '#e5f3eb' },
  permissionOptionText: { color: '#53665b', fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  permissionOptionTextSelected: { color: '#087f5b' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  pill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  pillSelected: { borderColor: '#087f5b', backgroundColor: '#e5f3eb' },
  pillText: { color: '#53665b', fontSize: 11, fontWeight: '700' },
  pillTextSelected: { color: '#087f5b' },
  destructivePill: { borderColor: '#f2d6d1', backgroundColor: '#fff3f0' },
  destructiveText: { color: '#9a392b' },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#edf2ee' },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  metricCard: { flexGrow: 1, minWidth: '46%', padding: 12, borderRadius: 12, backgroundColor: '#f2f8f4' },
  metricValue: { color: '#087f5b', fontSize: 19, fontWeight: '800' },
  metricLabel: { marginTop: 3, color: '#53665b', fontSize: 10, lineHeight: 15 },
  emptyText: { marginTop: 10, color: '#64766b', fontSize: 12 },
  errorPanel: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: '#fff3f0' },
  errorText: { color: '#8a3125', fontSize: 12, lineHeight: 18 },
  retryButton: { alignSelf: 'flex-start', marginTop: 8 },
  retryText: { color: '#087f5b', fontWeight: '800' },
  successText: { marginTop: 10, color: '#087f5b', fontSize: 12, fontWeight: '700' },
  notice: { marginTop: 12, padding: 12, borderRadius: 11, backgroundColor: '#fff8e8' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  refreshButton: { alignSelf: 'center', marginTop: 16, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: '#e5f3eb' },
  refreshText: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
});
