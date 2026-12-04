import { Stack, useLocalSearchParams } from 'expo-router';

import PropertyBrowseScreen from '@/components/PropertyBrowseScreen';

export default function PropertyCategoryScreen() {
  const params = useLocalSearchParams<{ category?: string | string[] }>();
  const category = Array.isArray(params.category) ? params.category[0] : params.category;

  return (
    <>
      <Stack.Screen options={{ title: 'Property category', headerShown: true }} />
      <PropertyBrowseScreen category={category} mode="category" />
    </>
  );
}
