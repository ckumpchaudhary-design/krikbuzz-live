import assert from 'node:assert/strict';
import test from 'node:test';
import { validateBackendConfig } from '../services/apiConfig';

test('validateBackendConfig rejects missing VITE_API_BASE_URL without falling back to local URL', () => {
  const cfg = validateBackendConfig(undefined, undefined);
  assert.equal(cfg.isConfigured, false);
  assert.equal(cfg.isWsConfigured, false);
  assert.equal(cfg.baseUrl, '');
  assert.equal(cfg.wsBaseUrl, '');
  assert.match(cfg.configError ?? '', /VITE_API_BASE_URL/);
  assert.equal((cfg.configError ?? '').includes('localhost'), false);
});

test('validateBackendConfig accepts valid https VITE_API_BASE_URL and derives wss:// /ws', () => {
  const cfg = validateBackendConfig('https://api.example.com/', undefined);
  assert.equal(cfg.isConfigured, true);
  assert.equal(cfg.isWsConfigured, true);
  assert.equal(cfg.baseUrl, 'https://api.example.com');
  assert.equal(cfg.wsBaseUrl, 'wss://api.example.com/ws');
  assert.equal(cfg.configError, null);
  assert.equal(cfg.wsConfigError, null);
});

test('validateBackendConfig uses explicit VITE_WS_BASE_URL and appends /ws when needed', () => {
  const cfg = validateBackendConfig('https://api.example.com', 'wss://ws.example.com');
  assert.equal(cfg.isConfigured, true);
  assert.equal(cfg.isWsConfigured, true);
  assert.equal(cfg.wsBaseUrl, 'wss://ws.example.com/ws');
});

test('validateBackendConfig rejects invalid protocols cleanly', () => {
  const cfg = validateBackendConfig('ftp://bad.example.com', 'http://bad-ws.example.com');
  assert.equal(cfg.isConfigured, false);
  assert.equal(cfg.isWsConfigured, false);
  assert.match(cfg.configError ?? '', /http:\/\/ or https:\/\//);
  assert.match(cfg.wsConfigError ?? '', /ws:\/\/ or wss:\/\//);
});
