export function sessionCookieOptions(environment, maxAge) {
  const isProduction = environment === 'production';
  return {
    httpOnly: true,
    sameSite: isProduction ? 'none' : 'lax',
    secure: isProduction,
    path: '/',
    maxAge
  };
}
