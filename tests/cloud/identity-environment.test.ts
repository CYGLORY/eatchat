import { describe, expect, it, vi } from 'vitest';
import { readEnvironmentKind, requireEnvironment } from '../../cloudfunctions/shared/environment';
import { CloudFunctionError } from '../../cloudfunctions/shared/errors';
import { hashOpenId, requireOpenId } from '../../cloudfunctions/shared/identity';
import { consoleSafeLogger, type SafeLogEvent } from '../../cloudfunctions/shared/logger';

describe('identity and environment boundaries', () => {
  it('hashes identity deterministically without exposing the source', () => {
    expect(hashOpenId('openid-a')).toMatch(/^[a-f0-9]{64}$/);
    expect(hashOpenId('openid-a')).toBe(hashOpenId('openid-a'));
    expect(hashOpenId('openid-a')).not.toContain('openid-a');
  });

  it('distinguishes missing identity, permission, and revision conflict', () => {
    expect(() => requireOpenId(undefined)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHENTICATED' })
    );
    expect(new CloudFunctionError('CONFLICT', '内容已更新').code).toBe('CONFLICT');
  });

  it('rejects environment drift and invalid configuration', () => {
    expect(() => requireEnvironment('test', 'production')).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' })
    );
    expect(readEnvironmentKind('test')).toBe('test');
    expect(() => readEnvironmentKind('development')).toThrowError(
      expect.objectContaining({ code: 'UNAVAILABLE' })
    );
  });

  it('rebuilds safe logs without caller-provided sensitive fields', () => {
    const event: SafeLogEvent = {
      requestId: 'request-1',
      functionName: 'favorites',
      action: 'set',
      targetId: 'openid-secret',
      result: 'error',
      errorCode: 'FORBIDDEN',
      durationMs: 12
    };
    Reflect.set(event, 'openId', 'openid-secret');
    Reflect.set(event, 'requestBody', { favorite: true, secret: 'request-secret' });
    Reflect.set(event, 'preciseLocation', { latitude: 36.6, longitude: 101.7 });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    consoleSafeLogger.write(event);

    const serialized = consoleInfo.mock.calls[0]?.[0];
    consoleInfo.mockRestore();
    expect(typeof serialized).toBe('string');
    expect(serialized).not.toContain('openid-secret');
    expect(serialized).not.toContain('request-secret');
    const output = JSON.parse(String(serialized)) as Record<string, unknown>;
    expect(Object.keys(output).sort()).toEqual([
      'action',
      'durationMs',
      'errorCode',
      'functionName',
      'requestId',
      'result',
      'targetIdHash'
    ]);
    expect(output).toMatchObject({
      requestId: 'request-1',
      functionName: 'favorites',
      action: 'set',
      result: 'error',
      errorCode: 'FORBIDDEN',
      durationMs: 12,
      targetIdHash: hashOpenId('openid-secret')
    });
  });

  it('omits unrecognized runtime error codes', () => {
    const event: SafeLogEvent = {
      requestId: 'request-2',
      functionName: 'catalog',
      action: 'list',
      result: 'error',
      durationMs: 8
    };
    Reflect.set(event, 'errorCode', 'database-password');
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    consoleSafeLogger.write(event);

    const serialized = consoleInfo.mock.calls[0]?.[0];
    consoleInfo.mockRestore();
    expect(serialized).not.toContain('database-password');
    expect(JSON.parse(String(serialized))).not.toHaveProperty('errorCode');
  });

  it('drops sensitive objects assigned to otherwise allowed log keys', () => {
    const event: SafeLogEvent = {
      requestId: 'request-3',
      functionName: 'catalog',
      action: 'list',
      targetId: 'store-1',
      result: 'ok',
      errorCode: 'INTERNAL',
      durationMs: 3
    };
    const secret = 'openid-and-request-secret';
    Reflect.set(event, 'requestId', { openId: secret });
    Reflect.set(event, 'functionName', { request: { secret } });
    Reflect.set(event, 'action', { preciseLocation: { latitude: 36.6, longitude: 101.7 } });
    Reflect.set(event, 'targetId', { secret });
    Reflect.set(event, 'result', { secret });
    Reflect.set(event, 'errorCode', { secret });
    Reflect.set(event, 'durationMs', { secret });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    consoleSafeLogger.write(event);

    const serialized = consoleInfo.mock.calls[0]?.[0];
    consoleInfo.mockRestore();
    expect(serialized).not.toContain(secret);
    expect(JSON.parse(String(serialized))).toEqual({});
  });
});
