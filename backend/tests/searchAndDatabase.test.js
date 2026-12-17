import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiApp } from '../app.js';
import {
  matchesSearchRecord,
  persistAnalysisPipeline,
  searchUserReports,
} from '../services/database.js';
import { hashPassword, generateTokenJti, signAccessToken } from '../utils/crypto.js';
import { createAuthRecord, createUserWithProfile } from '../services/database.js';

function startTestServer() {
  const app = createApiApp();
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

test('matchesSearchRecord matches title, summary, findings, and source URLs case-insensitively', () => {
  const record = {
    id: 'rep-1',
    title: 'Solar Eclipse Photo Verification',
    subtitle: 'Astronomy telemetry check',
    summary: 'Confirmed against NASA Goddard observation archive.',
    mediaType: 'Image',
    result: 'Likely Real',
    sourceUrl: 'https://science.nasa.gov/eclipses/',
    findings: ['Sensor grain uniform across corona'],
    sources: [{ title: 'NASA Goddard Fact Sheet', url: 'https://science.nasa.gov/eclipses/' }],
  };

  assert.equal(matchesSearchRecord(record, 'goddard'), true);
  assert.equal(matchesSearchRecord(record, 'sensor corona'), true);
  assert.equal(matchesSearchRecord(record, 'science.nasa.gov'), true);
  assert.equal(matchesSearchRecord(record, 'deepfake audio'), false);
  assert.equal(matchesSearchRecord(record, '   '), false);
});

test('/api/v1/search validates auth, empty query, SSRF URLs, and searches persisted user reports', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1) Unauthenticated request is rejected
    const unauthRes = await fetch(`${baseUrl}/api/v1/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'eclipse' }),
    });
    assert.equal(unauthRes.status, 401);

    // 2) Provision test user + persisted report
    const uniqueEmail = `search-test-${Date.now()}@example.com`;
    const passwordHash = await hashPassword('SearchTest!2026');
    const user = await createUserWithProfile({
      email: uniqueEmail,
      passwordHash,
      fullName: 'Search Tester',
      role: 'USER',
    });
    const jti = generateTokenJti();
    await createAuthRecord({
      userId: user.id,
      tokenJti: jti,
      ipAddress: '127.0.0.1',
      userAgent: 'node-test',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const token = signAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      jti,
    });

    await persistAnalysisPipeline({
      userId: user.id,
      requestInput: {
        mode: 'claim',
        url: '',
        claim: 'Arctic sea ice extent reached a seasonal record.',
        fileName: '',
        mimeType: '',
        toolFocus: 'Source Analysis',
      },
      orchestrationResult: {
        mediaType: 'Text',
        result: 'Likely Real',
        confidence: 89,
        title: 'Arctic Sea Ice Extent Check',
        subtitle: 'NSIDC satellite archive verification',
        summary: 'Matches NSIDC Cryosphere Today telemetry logs.',
        findings: ['Satellite passive microwave readings match claim.'],
        signals: [{ label: 'NSIDC Match', status: 'pass', detail: 'Verified' }],
        sources: [{ title: 'NSIDC Data Portal', url: 'https://nsidc.org/' }],
        agentExecutions: [],
      },
    });

    // 3) Empty input returns friendly 400 validation error
    const emptyRes = await fetch(`${baseUrl}/api/v1/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query: '   ' }),
    });
    assert.equal(emptyRes.status, 400);
    const emptyJson = await emptyRes.json();
    assert.match(emptyJson.error, /enter a topic/i);

    // 4) SSRF loopback URL returns 400 policy error
    const ssrfRes = await fetch(`${baseUrl}/api/v1/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query: 'http://127.0.0.1:8080/internal' }),
    });
    assert.equal(ssrfRes.status, 400);
    const ssrfJson = await ssrfRes.json();
    assert.match(ssrfJson.error, /blocked by security policy/i);

    // 5) Database search returns matching persisted report
    const dbRes = await fetch(`${baseUrl}/api/v1/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query: 'Arctic sea ice' }),
    });
    assert.equal(dbRes.status, 200);
    const dbJson = await dbRes.json();
    assert.equal(dbJson.source, 'database');
    assert.equal(dbJson.results.length, 1);
    assert.equal(dbJson.results[0].title, 'Arctic Sea Ice Extent Check');

    // 6) Direct database search helper returns expected match
    const directMatches = await searchUserReports(user.id, 'NSIDC');
    assert.equal(directMatches.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
