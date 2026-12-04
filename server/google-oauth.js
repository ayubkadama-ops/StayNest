export async function verifyGoogleIdToken(oauthClient, idToken, audience) {
  if (typeof idToken !== 'string' || !idToken.trim() || !audience) {
    throw new Error('Google did not return a verifiable ID token.');
  }

  const ticket = await oauthClient.verifyIdToken({
    idToken,
    audience
  });
  const profile = ticket.getPayload();
  if (
    !profile ||
    typeof profile.sub !== 'string' ||
    typeof profile.email !== 'string' ||
    profile.email_verified !== true
  ) {
    throw new Error('Google must provide a valid ID and verified email address.');
  }
  return profile;
}
