import { Text, TextInput, View } from 'react-native';

export default function LocationPinPicker({
  latitude,
  longitude,
  onChange,
}: {
  latitude: string;
  longitude: string;
  onChange: (latitude: string, longitude: string) => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: '#53665b', fontSize: 13, lineHeight: 19 }}>
        Add an optional map pin. Without a pin, no OpenStreetMap location link is shown publicly.
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          accessibilityLabel="Map pin latitude"
          keyboardType="decimal-pad"
          onChangeText={(value) => onChange(value, longitude)}
          placeholder="Latitude"
          placeholderTextColor="#718176"
          style={{ flex: 1, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 12, color: '#102b24', backgroundColor: '#fff' }}
          value={latitude}
        />
        <TextInput
          accessibilityLabel="Map pin longitude"
          keyboardType="decimal-pad"
          onChangeText={(value) => onChange(latitude, value)}
          placeholder="Longitude"
          placeholderTextColor="#718176"
          style={{ flex: 1, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 12, color: '#102b24', backgroundColor: '#fff' }}
          value={longitude}
        />
      </View>
      <Text style={{ color: '#718176', fontSize: 11 }}>
        Tip: tap “Open in map” on OpenStreetMap, choose the property, and copy its coordinates here.
      </Text>
    </View>
  );
}
