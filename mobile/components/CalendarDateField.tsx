import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet } from 'react-native';

import { Text, View } from '@/components/Themed';
import AnimatedPressable from '@/components/AnimatedPressable';
import { playHaptic } from '@/constants/haptics';

type CalendarDateFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  minimumDate?: string;
};

function localDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

export default function CalendarDateField({
  label,
  value,
  onChange,
  minimumDate = localDateValue(new Date()),
}: CalendarDateFieldProps) {
  const selectedDate = parseDate(value);
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const selected = selectedDate ?? new Date();
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  const minimum = parseDate(minimumDate) ?? new Date();
  const monthLabel = visibleMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const daysInMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    0,
  ).getDate();
  const firstWeekday = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1).getDay();
  const days = useMemo(
    () => Array.from({ length: daysInMonth }, (_, index) => index + 1),
    [daysInMonth],
  );
  const minimumMonth = new Date(minimum.getFullYear(), minimum.getMonth(), 1);
  const canGoBack = visibleMonth.getTime() > minimumMonth.getTime();

  useEffect(() => {
    if (!open) return;
    const selected = parseDate(value);
    if (selected) setVisibleMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
  }, [open, value]);

  const moveMonth = (amount: number) => {
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  };

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <AnimatedPressable
        accessibilityLabel={`${label}: ${value || 'Choose a date'}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen((current) => !current);
        }}
        style={styles.dateButton}>
        <Text style={value ? styles.dateText : styles.placeholder}>
          {value || 'Choose a date'}
        </Text>
        <Text style={styles.calendarIcon}>▦</Text>
      </AnimatedPressable>
      <Modal
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        transparent
        visible={open}>
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityLabel="Close calendar"
            accessibilityRole="button"
            onPress={() => setOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.calendar}>
            <View style={styles.calendarTitleRow}>
              <Text accessibilityRole="header" style={styles.calendarTitle}>Choose {label.toLowerCase()}</Text>
              <Pressable
                accessibilityLabel="Close calendar"
                accessibilityRole="button"
                onPress={() => setOpen(false)}
                style={styles.closeButton}>
                <Text style={styles.closeButtonText}>×</Text>
              </Pressable>
            </View>
            <View style={styles.monthHeader}>
              <Pressable
                accessibilityLabel="Previous month"
                accessibilityRole="button"
                disabled={!canGoBack}
                onPress={() => {
                  void playHaptic('tap');
                  moveMonth(-1);
                }}
                style={[styles.monthButton, !canGoBack && styles.disabledButton]}>
                <Text style={styles.monthButtonText}>‹</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.monthLabel}>{monthLabel}</Text>
              <Pressable
                accessibilityLabel="Next month"
                accessibilityRole="button"
                onPress={() => {
                  void playHaptic('tap');
                  moveMonth(1);
                }}
                style={styles.monthButton}>
                <Text style={styles.monthButtonText}>›</Text>
              </Pressable>
            </View>
            <View style={styles.grid}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
                <Text key={`${day}-${index}`} style={styles.weekday}>{day}</Text>
              ))}
              {Array.from({ length: firstWeekday }, (_, index) => (
                <View key={`empty-${index}`} style={styles.dayCell} />
              ))}
              {days.map((day) => {
                const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
                const dateValue = localDateValue(date);
                const disabled = dateValue < minimumDate;
                const selected = dateValue === value;
                return (
                  <AnimatedPressable
                    accessibilityLabel={date.toLocaleDateString()}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled }}
                    disabled={disabled}
                    key={dateValue}
                    onPress={() => {
                      onChange(dateValue);
                      setOpen(false);
                    }}
                    style={[styles.dayCell, selected && styles.selectedDay, disabled && styles.disabledDay]}>
                    <Text style={[styles.dayText, selected && styles.selectedDayText, disabled && styles.disabledDayText]}>
                      {day}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
            <Text style={styles.hint}>Dates before {minimumDate} are unavailable.</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  label: { color: '#40584e', fontSize: 12, fontWeight: '700' },
  dateButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 12, backgroundColor: '#fff' },
  dateText: { color: '#102b24', fontSize: 14 },
  placeholder: { color: '#718176', fontSize: 14 },
  calendarIcon: { color: '#087f5b', fontSize: 17, fontWeight: '800' },
  modalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(8,31,24,0.34)' },
  calendar: { width: '100%', maxWidth: 380, padding: 16, borderWidth: 1, borderColor: 'rgba(220,230,224,0.88)', borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.94)', elevation: 12 },
  calendarTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  calendarTitle: { color: '#173222', fontSize: 18, fontWeight: '800' },
  closeButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: '#edf5ef' },
  closeButtonText: { color: '#365347', fontSize: 22, lineHeight: 25, fontWeight: '700' },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  monthButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#edf5ef' },
  disabledButton: { opacity: 0.4 },
  monthButtonText: { color: '#087f5b', fontSize: 24, lineHeight: 26, fontWeight: '700' },
  monthLabel: { color: '#173222', fontSize: 14, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.2857%', paddingVertical: 7, color: '#718176', fontSize: 10, fontWeight: '700', textAlign: 'center' },
  dayCell: { width: '14.2857%', height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
  dayText: { color: '#173222', fontSize: 13, fontWeight: '600' },
  selectedDay: { backgroundColor: '#087f5b' },
  selectedDayText: { color: '#fff', fontWeight: '800' },
  disabledDay: { opacity: 0.45 },
  disabledDayText: { color: '#9aa8a0' },
  hint: { marginTop: 6, color: '#718176', fontSize: 11 },
});
