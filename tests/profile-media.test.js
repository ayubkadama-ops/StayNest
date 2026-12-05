import assert from 'node:assert/strict';
import test from 'node:test';
import { persistProfileImageUrl } from '../server/profile-media.js';

test('profile image writes synchronize tenant and agent profile fields', async () => {
  const writes = [];
  const connection = {
    async execute(query, values) {
      writes.push({ query, values });
    }
  };

  await persistProfileImageUrl(connection, 42, 'https://res.cloudinary.com/example/image/upload/profile.webp');

  assert.deepEqual(writes, [
    {
      query: 'UPDATE user_profiles SET avatar_url=? WHERE user_id=?',
      values: ['https://res.cloudinary.com/example/image/upload/profile.webp', 42]
    },
    {
      query: 'UPDATE agent_profiles SET profile_image_url=? WHERE user_id=?',
      values: ['https://res.cloudinary.com/example/image/upload/profile.webp', 42]
    }
  ]);
});
