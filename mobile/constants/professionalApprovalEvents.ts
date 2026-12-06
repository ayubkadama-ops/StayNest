import { DeviceEventEmitter } from 'react-native';

export type ApprovalContact = {
  email: string | null;
  whatsapp: string | null;
  displayPhone: string | null;
};

export type ProfessionalApprovalNotice = {
  status: 'pending' | 'rejected';
  message: string;
  contact: ApprovalContact;
  supportLink: string | null;
};

const EVENT_NAME = 'makazigo:professional-approval-required';

export function emitProfessionalApprovalNotice(value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return;
  const record = value as Record<string, unknown>;
  if (record.approvalRequired !== true || typeof record.error !== 'string') return;
  const contactValue = record.approvalContact;
  const contact = typeof contactValue === 'object' && contactValue !== null
    ? contactValue as Record<string, unknown>
    : {};
  const status = record.professionalApprovalStatus === 'rejected' ? 'rejected' : 'pending';
  DeviceEventEmitter.emit(EVENT_NAME, {
    status,
    message: record.error,
    contact: {
      email: typeof contact.email === 'string' ? contact.email : null,
      whatsapp: typeof contact.whatsapp === 'string' ? contact.whatsapp : null,
      displayPhone: typeof contact.displayPhone === 'string' ? contact.displayPhone : null,
    },
    supportLink: typeof record.supportLink === 'string' ? record.supportLink : null,
  } satisfies ProfessionalApprovalNotice);
}

export function addProfessionalApprovalNoticeListener(
  listener: (notice: ProfessionalApprovalNotice) => void,
): { remove: () => void } {
  return DeviceEventEmitter.addListener(EVENT_NAME, listener);
}
