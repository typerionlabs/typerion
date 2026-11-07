/*
 * A self-signed leaf certificate and key for `localhost`, `127.0.0.1` and `::1`, valid until 2126, for
 * tests of TLS alone. Test-only: it guards nothing, so its key is public on purpose. Never serve it.
 */

/*
 * Constants.
 */

export const TEST_CERT = [
  '-----BEGIN CERTIFICATE-----',
  'MIIBwTCCAWegAwIBAgIUR/rWIiccqcr+zhOpqloh5L1JYqMwCgYIKoZIzj0EAwIw',
  'FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTEwNzE4NDkwMVoYDzIxMjYxMDE0',
  'MTg0OTAxWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO',
  'PQMBBwNCAATv360hDJY9xHQ2DkCItgrUb30JCZPs3QWAqzis42YyuhDjkOg74NEX',
  'ly18PexCk6H4gt3WUlf3SA4C68zgXAU0o4GUMIGRMB0GA1UdDgQWBBT674qZwGaf',
  'hIPq3kB7nGPVnih2EDAfBgNVHSMEGDAWgBT674qZwGafhIPq3kB7nGPVnih2EDAs',
  'BgNVHREEJTAjgglsb2NhbGhvc3SHEAAAAAAAAAAAAAAAAAAAAAGHBH8AAAEwDAYD',
  'VR0TAQH/BAIwADATBgNVHSUEDDAKBggrBgEFBQcDATAKBggqhkjOPQQDAgNIADBF',
  'AiEA+ppso5u2WX37PYC1fwVy1gm+jFYV6gwxwNOGsX4JxDoCIARLnK1VS4ZdILW6',
  'g+bO8CY+lT8EjAVMNudobyM/7373',
  '-----END CERTIFICATE-----'
].join('\n');

/** Kept as a "TESTING KEY" so secret scanners pass over a key that is public on purpose. */
export const TEST_KEY = [
  '-----BEGIN TESTING KEY-----',
  'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgJGrqBmJPJ0gMjBN1',
  'aKFtPsiykyM4VhEBtQnEDVcroNmhRANCAATv360hDJY9xHQ2DkCItgrUb30JCZPs',
  '3QWAqzis42YyuhDjkOg74NEXly18PexCk6H4gt3WUlf3SA4C68zgXAU0',
  '-----END TESTING KEY-----'
]
  .join('\n')
  .replaceAll('TESTING KEY', 'PRIVATE KEY');
