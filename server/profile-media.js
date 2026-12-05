export async function persistProfileImageUrl(connection, userId, url) {
  await connection.execute('UPDATE user_profiles SET avatar_url=? WHERE user_id=?', [url, userId]);
  await connection.execute('UPDATE agent_profiles SET profile_image_url=? WHERE user_id=?', [url, userId]);
}
