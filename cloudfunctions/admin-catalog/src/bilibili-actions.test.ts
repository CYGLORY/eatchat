import { describe, expect, it } from 'vitest';
import { CloudFunctionError } from '../../shared/errors';
import { parseAdminRequest } from './admin-validation';

describe('admin request parsing: B站抓取与图片上传', () => {
  it('解析按 UID 获取博主请求', () => {
    const parsed = parseAdminRequest({ action: 'fetchBilibili', uid: '1244310984' });
    expect(parsed).toEqual({ action: 'fetchBilibili', uid: '1244310984', bvid: undefined });
  });

  it('解析按 BVid 获取视频请求', () => {
    const parsed = parseAdminRequest({ action: 'fetchBilibili', bvid: 'BV1gpba6UEDg' });
    expect(parsed).toMatchObject({ action: 'fetchBilibili', bvid: 'BV1gpba6UEDg' });
  });

  it('缺少 uid 与 bvid 时拒绝', () => {
    expect(() => parseAdminRequest({ action: 'fetchBilibili' })).toThrow(CloudFunctionError);
  });

  it('uid 格式非法时拒绝', () => {
    expect(() => parseAdminRequest({ action: 'fetchBilibili', uid: 'abc' })).toThrow(CloudFunctionError);
  });

  it('bvid 格式非法时拒绝', () => {
    expect(() => parseAdminRequest({ action: 'fetchBilibili', bvid: '123' })).toThrow(CloudFunctionError);
  });

  it('解析图片上传请求', () => {
    const parsed = parseAdminRequest({
      action: 'uploadImage',
      directory: 'bloggers',
      sourceUrl: 'https://i0.hdslb.com/avatar.jpg'
    });
    expect(parsed).toMatchObject({
      action: 'uploadImage',
      directory: 'bloggers',
      sourceUrl: 'https://i0.hdslb.com/avatar.jpg'
    });
  });

  it('uploadImage 的 directory 非法时拒绝', () => {
    expect(() =>
      parseAdminRequest({ action: 'uploadImage', directory: 'avatar', sourceUrl: 'https://x/y.jpg' })
    ).toThrow(CloudFunctionError);
  });

  it('fetchBilibili 不允许额外字段', () => {
    expect(() =>
      parseAdminRequest({ action: 'fetchBilibili', uid: '1', extra: 'x' })
    ).toThrow(CloudFunctionError);
  });
});
