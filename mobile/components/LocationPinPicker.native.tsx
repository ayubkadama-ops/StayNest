import { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import WebView, { type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import { Text } from '@/components/Themed';

const mapHtml = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#map{height:100%;margin:0}body{font-family:system-ui,sans-serif}</style>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
</head><body><div id="map"></div><script>
const map=L.map('map',{zoomControl:true}).setView([-6.8,39.25],6);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
let marker=null;
function pin(lat,lng){
  if(marker)marker.setLatLng([lat,lng]);
  else{marker=L.marker([lat,lng],{draggable:true}).addTo(map);marker.on('dragend',()=>{const p=marker.getLatLng();send(p.lat,p.lng)})}
  map.setView([lat,lng],15);
  send(lat,lng);
}
function send(lat,lng){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({latitude:lat,longitude:lng}))}
map.on('click',event=>pin(event.latlng.lat,event.latlng.lng));
window.setListingPin=pin;
</script></body></html>`;

export default function LocationPinPicker({
  latitude,
  longitude,
  onChange,
}: {
  latitude: string;
  longitude: string;
  onChange: (latitude: string, longitude: string) => void;
}) {
  const mapRef = useRef<WebView | null>(null);
  const coordinates = parseCoordinates(latitude, longitude);
  const onMessage = (event: WebViewMessageEvent) => {
    try {
      const value: unknown = JSON.parse(event.nativeEvent.data);
      if (!value || typeof value !== 'object') return;
      const point = value as { latitude?: unknown; longitude?: unknown };
      if (typeof point.latitude !== 'number' || typeof point.longitude !== 'number'
        || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)
        || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) return;
      onChange(point.latitude.toFixed(6), point.longitude.toFixed(6));
    } catch (error) {
      console.warn('OpenStreetMap returned an invalid pin:', error);
    }
  };
  const clearPin = () => {
    onChange('', '');
    mapRef.current?.injectJavaScript('if(marker){map.removeLayer(marker);marker=null}true;');
  };

  return (
    <View style={styles.container}>
      <Text style={styles.caption}>Optional: tap or drag the pin to the property location. The public map uses an approximate coordinate.</Text>
      <View style={styles.mapFrame}>
        {/* The package's Expo web stub declares native WebView props as `never`. */}
        {/* @ts-expect-error This platform-specific file uses the native WebView implementation. */}
        <WebView
          ref={mapRef}
          javaScriptEnabled
          originWhitelist={['https://*']}
          onShouldStartLoadWithRequest={(request: WebViewNavigation) => {
            try {
              const hostname = new URL(request.url).hostname.toLowerCase();
              return hostname === 'www.openstreetmap.org'
                || hostname === 'unpkg.com'
                || /^([abc]\.)?tile\.openstreetmap\.org$/.test(hostname);
            } catch {
              return false;
            }
          }}
          onMessage={onMessage}
          source={{ html: mapHtml, baseUrl: 'https://www.openstreetmap.org' }}
          style={styles.map}
          onLoadEnd={() => {
            if (coordinates) {
              mapRef.current?.injectJavaScript(`window.setListingPin(${coordinates.latitude},${coordinates.longitude});true;`);
            }
          }}
        />
      </View>
      {coordinates ? (
        <View style={styles.pinRow}>
          <Text style={styles.pinText}>Pinned {coordinates.latitude.toFixed(5)}, {coordinates.longitude.toFixed(5)}</Text>
          <Pressable accessibilityRole="button" onPress={clearPin} style={styles.clearButton}>
            <Text style={styles.clearText}>Remove pin</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.emptyPin}>No public map pin selected.</Text>
      )}
    </View>
  );
}

function parseCoordinates(latitude: string, longitude: string) {
  if (!latitude.trim() || !longitude.trim()) return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { latitude: lat, longitude: lon };
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  caption: { color: '#53665b', fontSize: 13, lineHeight: 19 },
  mapFrame: { height: 245, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: '#cbd8d0' },
  map: { flex: 1, backgroundColor: '#e8f0eb' },
  pinRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pinText: { flex: 1, color: '#53665b', fontSize: 12 },
  clearButton: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, backgroundColor: '#edf5ef' },
  clearText: { color: '#087f5b', fontSize: 12, fontWeight: '700' },
  emptyPin: { color: '#718176', fontSize: 12 },
});
