import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
} from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import {
  registerAccount,
  type RegistrationIdentityDocuments,
  type RegistrationInput,
  type RegistrationResult,
} from '@/constants/marketplaceApi';

type RegistrationForm = RegistrationInput & { confirmPassword: string };
type TextField = Exclude<keyof RegistrationForm, 'role' | 'rememberMe'>;
type IdentityPhotoKey = 'document' | 'backDocument' | 'selfie';
type IdentityPhoto = { uri: string; name: string; file: Blob };

const steps = ['Account type', 'Contact details', 'Secure your account'];

function getIdentityPhoto(asset: ImagePicker.ImagePickerAsset): IdentityPhoto {
  const mimeType = asset.mimeType?.toLowerCase();
  const uriName = asset.fileName || asset.uri.split('/').pop()?.split('?')[0] || '';
  const extension = uriName.split('.').pop()?.toLowerCase();
  const detectedMimeType = mimeType || (
    extension === 'png'
      ? 'image/png'
      : extension === 'jpg' || extension === 'jpeg'
        ? 'image/jpeg'
        : null
  );
  if (!detectedMimeType || !['image/jpeg', 'image/png'].includes(detectedMimeType)) {
    throw new Error('Choose a JPG or PNG image. Other formats are not accepted for identity documents.');
  }
  const filenameExtension = detectedMimeType === 'image/png' ? 'png' : 'jpg';
  const name = uriName.toLowerCase().endsWith(`.${filenameExtension}`)
    || (filenameExtension === 'jpg' && uriName.toLowerCase().endsWith('.jpeg'))
    ? uriName
    : `identity-${Date.now()}.${filenameExtension}`;
  return { uri: asset.uri, name, file: new File(asset.uri) };
}

export default function SignupScreen() {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<RegistrationForm>({
    role: 'tenant',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    city: '',
    agencyName: '',
    bio: '',
    password: '',
    confirmPassword: '',
    rememberMe: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegistrationResult | null>(null);
  const [documentType, setDocumentType] = useState<'national_id' | 'passport'>('national_id');
  const [documentCountry, setDocumentCountry] = useState('TZ');
  const [idNumber, setIdNumber] = useState('');
  const [idFullName, setIdFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [identityConsent, setIdentityConsent] = useState(false);
  const [identityPhotos, setIdentityPhotos] = useState<Record<IdentityPhotoKey, IdentityPhoto | null>>({
    document: null,
    backDocument: null,
    selfie: null,
  });
  const needsIdentity = form.role === 'agent' || form.role === 'property_owner';

  const updateText = (field: TextField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError(null);
  };

  const renderPhotoPicker = (key: IdentityPhotoKey, label: string) => {
    const photo = identityPhotos[key];
    return (
      <View key={key} style={styles.photoSlot}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void chooseIdentityPhoto(key)}
          style={styles.photoPickerButton}>
          <Text style={styles.photoPickerText}>{photo ? `Replace ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}</Text>
        </Pressable>
        {photo ? (
          <View style={styles.photoPreview}>
            <Image accessibilityLabel={`${label} preview`} source={{ uri: photo.uri }} style={styles.photoThumbnail} />
            <Text numberOfLines={1} style={styles.photoFilename}>{photo.name}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  const validateStep = (currentStep: number): boolean => {
    if (currentStep === 0) {
      if (!form.firstName.trim() || !form.lastName.trim()) {
        setError('Enter your first and last name to continue.');
        return false;
      }
      return true;
    }

    if (currentStep === 1) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        setError('Enter a valid email address.');
        return false;
      }
      if (!/^\+?[0-9][0-9\s().-]{6,24}$/.test(form.phone.trim())) {
        setError('Enter a valid phone number.');
        return false;
      }
      if (!form.city.trim()) {
        setError('Enter your city or region.');
        return false;
      }
      return true;
    }

    const passwordTypes = [
      /[a-z]/.test(form.password),
      /[A-Z]/.test(form.password),
      /\d/.test(form.password),
      /[^A-Za-z0-9]/.test(form.password),
    ].filter(Boolean).length;
    if (form.password.length < 12 || form.password.length > 200 || passwordTypes < 3) {
      setError('Use at least 12 characters with at least three character types: lowercase, uppercase, number, or symbol.');
      return false;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return false;
    }
    if (needsIdentity) {
      if (!idNumber.trim() || idNumber.trim().length > 40 || !idFullName.trim()) {
        setError('Enter the ID number and full name exactly as shown on your document.');
        return false;
      }
      if (!/^[A-Z]{2}$/.test(documentCountry.trim().toUpperCase())) {
        setError('Enter the two-letter country code that issued your identity document.');
        return false;
      }
      const date = new Date(`${dateOfBirth}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(date.getTime())
        || date.toISOString().slice(0, 10) !== dateOfBirth || date.getTime() > Date.now()) {
        setError('Enter a valid date of birth in YYYY-MM-DD format.');
        return false;
      }
      if (!identityPhotos.document || !identityPhotos.selfie
        || (documentType === 'national_id' && !identityPhotos.backDocument)) {
        setError(documentType === 'national_id'
          ? 'Add the front and back of your NIDA and a selfie holding the ID.'
          : 'Add your passport photo and a selfie holding the passport.');
        return false;
      }
      if (!identityConsent) {
        setError('Consent to secure identity review is required to continue.');
        return false;
      }
    }
    return true;
  };

  const goForward = () => {
    if (!validateStep(step)) return;
    setError(null);
    setStep((current) => Math.min(current + 1, steps.length - 1));
  };

  const chooseIdentityPhoto = async (key: IdentityPhotoKey) => {
    setError(null);
    try {
      let pickerResult: ImagePicker.ImagePickerResult;
      if (key === 'selfie' && Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setError('Allow camera access to take a selfie holding your ID.');
          return;
        }
        pickerResult = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.9,
        });
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setError('Allow photo-library access to select your identity document image.');
          return;
        }
        pickerResult = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.9,
        });
      }
      if (!pickerResult.canceled && pickerResult.assets[0]) {
        const photo = getIdentityPhoto(pickerResult.assets[0]);
        setIdentityPhotos((current) => ({ ...current, [key]: photo }));
      }
    } catch (pickerError: unknown) {
      setError(pickerError instanceof Error ? pickerError.message : 'The identity photo could not be selected.');
    }
  };

  const submit = async () => {
    if (!validateStep(2)) return;
    setBusy(true);
    setError(null);
    try {
      const { confirmPassword: _confirmPassword, ...input } = form;
      let identityDocuments: RegistrationIdentityDocuments | undefined;
      if (needsIdentity) {
        const document = identityPhotos.document;
        const backDocument = identityPhotos.backDocument;
        const selfie = identityPhotos.selfie;
        if (!document || !selfie || (documentType === 'national_id' && !backDocument)) {
          setError('Add all required identity photos before creating your account.');
          return;
        }
        identityDocuments = {
          documentType,
          documentCountry,
          idNumber,
          fullName: idFullName,
          dateOfBirth,
          document: document.file,
          documentFilename: document.name,
          ...(documentType === 'national_id' && backDocument
            ? {
              backDocument: backDocument.file,
              backDocumentFilename: backDocument.name,
            }
            : {}),
          selfie: selfie.file,
          selfieFilename: selfie.name,
        };
      }
      setResult(await registerAccount(input, identityDocuments));
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Your account could not be created.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <Link href="/account" asChild>
          <Pressable accessibilityRole="button" style={styles.backLink}>
            <Text style={styles.backLinkText}>‹ Back to sign in</Text>
          </Pressable>
        </Link>
        <Text style={styles.eyebrow}>MAKAZI GO · TANZANIA</Text>
        <Text accessibilityRole="header" style={styles.title}>
          {result
            ? result.pendingApproval
              ? 'Application received'
              : 'Account created'
            : 'Create your account'}
        </Text>

        {result ? (
          <View style={styles.card}>
            <Text style={styles.resultTitle}>
              {result.pendingApproval
                ? 'Your agent profile is under review.'
                : 'Your account is ready for sign in.'}
            </Text>
            <Text style={styles.bodyText}>
              {result.pendingApproval
                ? result.message || 'You can sign in after an administrator approves your agent account.'
                : 'Your account is ready. Sign in with the email address and password you created.'}
            </Text>
            {result.approvalContact ? (
              <Text style={styles.bodyText}>
                Need an update? Contact {result.approvalContact.displayPhone || result.approvalContact.email || 'Makazi Go support'}.
              </Text>
            ) : null}
            <Link href="/account" asChild>
              <Pressable accessibilityRole="button" style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Continue to sign in</Text>
              </Pressable>
            </Link>
          </View>
        ) : (
          <View style={styles.card}>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 1, max: steps.length, now: step + 1 }}
              style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${((step + 1) / steps.length) * 100}%` }]} />
            </View>
            <Text style={styles.stepLabel}>
              Step {step + 1} of {steps.length} · {steps[step]}
            </Text>

            {step === 0 ? (
              <>
                <Text style={styles.fieldLabel}>I’m here as a</Text>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: form.role === 'tenant' }}
                  onPress={() => setForm((current) => ({ ...current, role: 'tenant' }))}
                  style={[styles.roleOption, form.role === 'tenant' && styles.roleOptionSelected]}>
                  <Text style={styles.roleTitle}>Tenant</Text>
                  <Text style={styles.roleDescription}>
                    Find a place, request a stay, and contact agents.
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: form.role === 'agent' }}
                  onPress={() => setForm((current) => ({ ...current, role: 'agent' }))}
                  style={[styles.roleOption, form.role === 'agent' && styles.roleOptionSelected]}>
                  <Text style={styles.roleTitle}>Property agent</Text>
                  <Text style={styles.roleDescription}>
                    Share listings and respond to customer enquiries.
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: form.role === 'property_owner' }}
                  onPress={() => setForm((current) => ({ ...current, role: 'property_owner' }))}
                  style={[styles.roleOption, form.role === 'property_owner' && styles.roleOptionSelected]}>
                  <Text style={styles.roleTitle}>Property owner</Text>
                  <Text style={styles.roleDescription}>
                    Advertise your own property and manage enquiries.
                  </Text>
                </Pressable>
                <View style={styles.nameFields}>
                  <View style={styles.nameField}>
                    <Text style={styles.fieldLabel}>First name</Text>
                    <TextInput
                      accessibilityLabel="First name"
                      autoComplete="given-name"
                      autoCorrect={false}
                      maxLength={80}
                      onChangeText={(value) => updateText('firstName', value)}
                      placeholder="First name"
                      placeholderTextColor="#52655a"
                      style={styles.input}
                      value={form.firstName}
                    />
                  </View>
                  <View style={styles.nameField}>
                    <Text style={styles.fieldLabel}>Last name</Text>
                    <TextInput
                      accessibilityLabel="Last name"
                      autoComplete="family-name"
                      autoCorrect={false}
                      maxLength={80}
                      onChangeText={(value) => updateText('lastName', value)}
                      placeholder="Last name"
                      placeholderTextColor="#52655a"
                      style={styles.input}
                      value={form.lastName}
                    />
                  </View>
                </View>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <Text style={styles.fieldLabel}>Email address</Text>
                <TextInput
                  accessibilityLabel="Email address"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  keyboardType="email-address"
                  maxLength={254}
                  onChangeText={(value) => updateText('email', value)}
                  placeholder="you@example.com"
                  placeholderTextColor="#52655a"
                  style={styles.input}
                  textContentType="emailAddress"
                  value={form.email}
                />
                <Text style={styles.fieldLabel}>Phone number</Text>
                <TextInput
                  accessibilityLabel="Phone number"
                  autoComplete="tel"
                  keyboardType="phone-pad"
                  maxLength={32}
                  onChangeText={(value) => updateText('phone', value)}
                  placeholder="+255 700 000 000"
                  placeholderTextColor="#52655a"
                  style={styles.input}
                  textContentType="telephoneNumber"
                  value={form.phone}
                />
                <Text style={styles.fieldLabel}>City or region</Text>
                <TextInput
                  accessibilityLabel="City or region"
                  maxLength={100}
                  onChangeText={(value) => updateText('city', value)}
                  placeholder="Dar es Salaam"
                  placeholderTextColor="#52655a"
                  style={styles.input}
                  value={form.city}
                />
                {form.role === 'agent' ? (
                  <>
                    <Text style={styles.fieldLabel}>Agency or business name (optional)</Text>
                    <TextInput
                      accessibilityLabel="Agency or business name"
                      maxLength={160}
                      onChangeText={(value) => updateText('agencyName', value)}
                      placeholder="Agency or business name"
                      placeholderTextColor="#52655a"
                      style={styles.input}
                      value={form.agencyName}
                    />
                    <Text style={styles.fieldLabel}>Professional introduction (optional)</Text>
                    <TextInput
                      accessibilityLabel="Professional introduction"
                      maxLength={5000}
                      multiline
                      onChangeText={(value) => updateText('bio', value)}
                      placeholder="Tell customers about your local expertise"
                      placeholderTextColor="#52655a"
                      style={[styles.input, styles.multilineInput]}
                      textAlignVertical="top"
                      value={form.bio}
                    />
                  </>
                ) : null}
              </>
            ) : null}

            {step === 2 ? (
              <>
                <View style={styles.summary}>
                  <Text style={styles.summaryTitle}>
                    {[form.firstName.trim(), form.lastName.trim()].filter(Boolean).join(' ') || 'Your account'}
                  </Text>
                  <Text style={styles.bodyText}>
                    {form.role === 'agent' ? 'Property agent' : form.role === 'property_owner' ? 'Property owner' : 'Tenant'} · {form.city.trim()}
                  </Text>
                </View>
                <Text style={styles.fieldLabel}>Password</Text>
                <TextInput
                  accessibilityLabel="Password"
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={(value) => updateText('password', value)}
                  placeholder="At least 12 characters"
                  placeholderTextColor="#52655a"
                  secureTextEntry
                  style={styles.input}
                  textContentType="newPassword"
                  value={form.password}
                />
                <Text style={styles.passwordHint}>
                  Use at least 12 characters and three character types.
                </Text>
                <Text style={styles.fieldLabel}>Confirm password</Text>
                <TextInput
                  accessibilityLabel="Confirm password"
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={(value) => updateText('confirmPassword', value)}
                  placeholder="Re-enter your password"
                  placeholderTextColor="#52655a"
                  secureTextEntry
                  style={styles.input}
                  textContentType="newPassword"
                  value={form.confirmPassword}
                />
                <View style={styles.rememberRow}>
                  <Text style={styles.fieldLabel}>Keep me signed in</Text>
                  <Switch
                    accessibilityLabel="Keep me signed in"
                    onValueChange={(rememberMe) => setForm((current) => ({ ...current, rememberMe }))}
                    trackColor={{ false: '#aebdb4', true: '#4e9a73' }}
                    value={form.rememberMe}
                  />
                </View>
                {needsIdentity ? (
                  <View style={styles.identitySection}>
                    <Text style={styles.identityTitle}>Identity verification</Text>
                    <Text style={styles.identityHint}>
                      Upload a clear ID image and a selfie holding the same ID. Files are submitted securely for manual review.
                    </Text>
                    <View style={styles.documentTypeRow}>
                      {([
                        ['national_id', 'NIDA'],
                        ['passport', 'Passport'],
                      ] as const).map(([value, label]) => (
                        <Pressable
                          accessibilityRole="radio"
                          accessibilityState={{ checked: documentType === value }}
                          key={value}
                          onPress={() => setDocumentType(value)}
                          style={[styles.documentTypeButton, documentType === value && styles.documentTypeButtonSelected]}>
                          <Text style={[styles.documentTypeText, documentType === value && styles.documentTypeTextSelected]}>
                            {label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Text style={styles.fieldLabel}>ID number</Text>
                    <TextInput
                      accessibilityLabel="ID number"
                      autoCapitalize="characters"
                      autoCorrect={false}
                      maxLength={40}
                      onChangeText={(value) => { setIdNumber(value); setError(null); }}
                      placeholder={documentType === 'national_id' ? 'NIDA number' : 'Passport number'}
                      placeholderTextColor="#52655a"
                      style={styles.input}
                      value={idNumber}
                    />
                    <Text style={styles.fieldLabel}>Full name as shown on ID</Text>
                    <TextInput
                      accessibilityLabel="Full name as shown on ID"
                      autoCapitalize="words"
                      autoCorrect={false}
                      maxLength={160}
                      onChangeText={(value) => { setIdFullName(value); setError(null); }}
                      placeholder="Name printed on your ID"
                      placeholderTextColor="#52655a"
                      style={styles.input}
                      value={idFullName}
                    />
                    <View style={styles.identityFields}>
                      <View style={styles.birthField}>
                        <Text style={styles.fieldLabel}>Date of birth</Text>
                        <TextInput
                          accessibilityLabel="Date of birth"
                          maxLength={10}
                          onChangeText={(value) => { setDateOfBirth(value); setError(null); }}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor="#52655a"
                          style={styles.input}
                          value={dateOfBirth}
                        />
                      </View>
                      <View style={styles.countryField}>
                        <Text style={styles.fieldLabel}>Country code</Text>
                        <TextInput
                          accessibilityLabel="Country code"
                          autoCapitalize="characters"
                          maxLength={2}
                          onChangeText={(value) => { setDocumentCountry(value.toUpperCase()); setError(null); }}
                          placeholder="TZ"
                          placeholderTextColor="#52655a"
                          style={styles.input}
                          value={documentCountry}
                        />
                      </View>
                    </View>
                    {renderPhotoPicker('document', 'Front of ID')}
                    {documentType === 'national_id'
                      ? renderPhotoPicker('backDocument', 'Back of NIDA')
                      : null}
                    {renderPhotoPicker('selfie', Platform.OS === 'web' ? 'Selfie holding your ID' : 'Take selfie holding your ID')}
                    <View style={styles.consentRow}>
                      <Switch
                        accessibilityLabel="Consent to secure identity review"
                        onValueChange={(value) => { setIdentityConsent(value); setError(null); }}
                        trackColor={{ false: '#aebdb4', true: '#4e9a73' }}
                        value={identityConsent}
                      />
                      <Text style={styles.consentText}>
                        I consent to secure processing of these identity documents for verification.
                      </Text>
                    </View>
                  </View>
                ) : null}
              </>
            ) : null}

            {error ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            ) : null}

            <View style={styles.actions}>
              {step > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    setError(null);
                    setStep((current) => current - 1);
                  }}
                  style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Back</Text>
                </Pressable>
              ) : null}
              {step < steps.length - 1 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={goForward}
                  style={[styles.primaryButton, step > 0 && styles.actionButton]}>
                  <Text style={styles.primaryButtonText}>Continue</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={submit}
                  style={[styles.primaryButton, busy && styles.disabled, styles.actionButton]}>
                  {busy ? <ActivityIndicator color="#ffffff" /> : null}
                  <Text style={styles.primaryButtonText}>
                    {busy ? 'Creating account…' : 'Create account'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f3f7f4',
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 36,
  },
  backLink: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
  },
  backLinkText: {
    color: '#07583d',
    fontSize: 14,
    fontWeight: '700',
  },
  eyebrow: {
    marginTop: 16,
    color: '#07583d',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  title: {
    marginTop: 8,
    marginBottom: 20,
    color: '#102b20',
    fontSize: 30,
    lineHeight: 37,
    fontWeight: '800',
  },
  card: {
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#cbd8cf',
    backgroundColor: '#ffffff',
  },
  progressTrack: {
    height: 8,
    overflow: 'hidden',
    borderRadius: 4,
    backgroundColor: '#dce6e0',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: '#087f5b',
  },
  stepLabel: {
    marginTop: 12,
    marginBottom: 16,
    color: '#354b40',
    fontSize: 13,
    fontWeight: '700',
  },
  fieldLabel: {
    marginTop: 10,
    marginBottom: 5,
    color: '#173222',
    fontSize: 14,
    fontWeight: '700',
  },
  roleOption: {
    marginTop: 8,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#aebdb4',
    backgroundColor: '#ffffff',
  },
  roleOptionSelected: {
    borderColor: '#087f5b',
    backgroundColor: '#e8f3ec',
  },
  roleTitle: {
    color: '#102b20',
    fontSize: 15,
    fontWeight: '800',
  },
  roleDescription: {
    marginTop: 4,
    color: '#354b40',
    fontSize: 13,
    lineHeight: 19,
  },
  nameFields: {
    flexDirection: 'row',
    gap: 10,
  },
  nameField: {
    flex: 1,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#879b8e',
    color: '#102b20',
    backgroundColor: '#ffffff',
    fontSize: 15,
  },
  multilineInput: {
    minHeight: 92,
    paddingTop: 12,
  },
  passwordHint: {
    marginTop: 6,
    color: '#354b40',
    fontSize: 12,
    lineHeight: 18,
  },
  summary: {
    marginBottom: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#e8f3ec',
  },
  summaryTitle: {
    color: '#102b20',
    fontSize: 15,
    fontWeight: '800',
  },
  bodyText: {
    marginTop: 8,
    color: '#354b40',
    fontSize: 14,
    lineHeight: 21,
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  identitySection: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#dce6e0',
  },
  identityTitle: {
    color: '#173222',
    fontSize: 17,
    fontWeight: '800',
  },
  identityHint: {
    marginTop: 6,
    color: '#52655a',
    fontSize: 13,
    lineHeight: 19,
  },
  documentTypeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  documentTypeButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#aebdb4',
    backgroundColor: '#ffffff',
  },
  documentTypeButtonSelected: {
    borderColor: '#087f5b',
    backgroundColor: '#e8f3ec',
  },
  documentTypeText: {
    color: '#354b40',
    fontSize: 13,
    fontWeight: '700',
  },
  documentTypeTextSelected: {
    color: '#087f5b',
  },
  identityFields: {
    flexDirection: 'row',
    gap: 10,
  },
  birthField: {
    flex: 1,
  },
  countryField: {
    width: 88,
  },
  photoSlot: {
    marginTop: 12,
  },
  photoPickerButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#087f5b',
    backgroundColor: '#f4faf6',
  },
  photoPickerText: {
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  photoPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  photoThumbnail: {
    width: 50,
    height: 50,
    borderRadius: 10,
    backgroundColor: '#e8f3ec',
  },
  photoFilename: {
    flex: 1,
    color: '#52655a',
    fontSize: 12,
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  consentText: {
    flex: 1,
    color: '#354b40',
    fontSize: 12,
    lineHeight: 18,
  },
  errorText: {
    marginTop: 12,
    color: '#8f211a',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  actionButton: {
    flex: 1,
    marginTop: 0,
  },
  primaryButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: '#07583d',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryButton: {
    minHeight: 48,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#879b8e',
    backgroundColor: '#ffffff',
  },
  secondaryButtonText: {
    color: '#173222',
    fontSize: 14,
    fontWeight: '700',
  },
  resultTitle: {
    color: '#102b20',
    fontSize: 18,
    lineHeight: 25,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.6,
  },
});
