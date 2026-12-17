import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  verifyAccessToken,
  signServiceHeaders,
  verifyServiceSignature,
  generateTokenJti,
} from '../utils/crypto.js';
import {
  evaluateLocalSecurityPolicy,
  isPrivateOrReservedHost,
  sanitizeText,
  validateExternalUrl,
} from '../services/securityPolicyEngine.js';

test('bcrypt password hashing verifies matching password and rejects wrong password', async () => {
  const hash = await hashPassword('SuperSecure!2026');
  assert.notEqual(hash, 'SuperSecure!2026');
  assert.ok(hash.startsWith('$2'));
  assert.equal(await verifyPassword('SuperSecure!2026', hash), true);
  assert.equal(await verifyPassword('WrongPassword', hash), false);
});

test('JWT access tokens sign and verify claims cleanly', () => {
  const jti = generateTokenJti();
  const token = signAccessToken({
    userId: 'user-123',
    email: 'analyst@yalidetector.ai',
    role: 'ANALYST',
    jti,
  });
  const decoded = verifyAccessToken(token);
  assert.equal(decoded.sub, 'user-123');
  assert.equal(decoded.role, 'ANALYST');
  assert.equal(decoded.jti, jti);
});

test('HMAC service-to-service headers authenticate valid payloads and reject tampering', () => {
  const body = { userId: 'user-123', mode: 'url', url: 'https://example.org/clip' };
  const headers = signServiceHeaders('express-gateway', body);
  assert.equal(
    verifyServiceSignature({
      serviceName: headers['X-Service-Name'],
      timestamp: headers['X-Service-Timestamp'],
      signature: headers['X-Service-Signature'],
      bodyObj: body,
    }),
    true
  );

  const tampered = { ...body, url: 'http://169.254.169.254/latest/meta-data/' };
  assert.equal(
    verifyServiceSignature({
      serviceName: headers['X-Service-Name'],
      timestamp: headers['X-Service-Timestamp'],
      signature: headers['X-Service-Signature'],
      bodyObj: tampered,
    }),
    false
  );
});

test('Security policy engine blocks SSRF loopback/metadata hosts and strips script tags', () => {
  assert.equal(isPrivateOrReservedHost('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedHost('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedHost('localhost'), true);
  assert.equal(validateExternalUrl('http://127.0.0.1:8080/admin').ok, false);
  assert.equal(validateExternalUrl('https://www.reuters.com/world/news').ok, true);

  const cleaned = sanitizeText('Hello <script>alert(1)</script> world', 200);
  assert.equal(cleaned, 'Hello  world');

  const denied = evaluateLocalSecurityPolicy({
    userId: 'user-1',
    role: 'USER',
    mode: 'url',
    url: 'http://169.254.169.254/latest/meta-data/',
  });
  assert.equal(denied.decision, 'DENY');

  const allowed = evaluateLocalSecurityPolicy({
    userId: 'user-1',
    role: 'ANALYST',
    mode: 'claim',
    claim: 'Claim to verify with citations.',
  });
  assert.equal(allowed.decision, 'ALLOW');
});
