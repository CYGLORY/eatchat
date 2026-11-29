import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import https from 'node:https';

// 关闭请求间隔限速与风控退避，避免单测被真实等待拖慢
process.env.BILI_MIN_INTERVAL_MS = '0';
process.env.BILI_RETRY_BACKOFF_MS = '0';

vi.mock('node:https', () => ({ default: { request: vi.fn() }, request: vi.fn() }));

import { fetchBilibili } from './bilibili-fetch';

const requestMock = https.request as unknown as Mock;

interface FakeRes {
  statusCode: number;
  on(event: string, cb: (chunk?: Buffer) => void): void;
}
interface FakeReq {
  on(_event: string, _cb: (err?: unknown) => void): void;
  end(): void;
  destroy(_err?: unknown): void;
}

function makeRes(payload: unknown, statusCode = 200): FakeRes {
  const body = Buffer.from(JSON.stringify(payload));
  return {
    statusCode,
    on(event, cb) {
      if (event === 'data') cb(body);
      if (event === 'end') cb();
    }
  };
}

function setHttps(route: (url: string) => { payload: unknown; status?: number }): void {
  requestMock.mockImplementation((url: unknown, _options: unknown, cb: unknown) => {
    const req: FakeReq = { on() {}, end() {}, destroy() {} };
    const { payload, status } = route(String(url));
    (cb as (res: FakeRes) => void)(makeRes(payload, status ?? 200));
    return req;
  });
}

afterEach(() => {
  requestMock.mockReset();
});

describe('fetchBilibili 字段映射', () => {
  it('按 UID 解析博主与最新视频', async () => {
    setHttps((url) => {
      if (url.includes('/x/web-interface/nav')) {
        return {
          payload: {
            code: 0,
            data: { wbi_img: { img_url: 'https://i0/hello.png', sub_url: 'https://i0/world.png' } }
          }
        };
      }
      if (url.includes('/x/space/acc/info')) {
        return { payload: { code: 0, data: { name: '温油辣辣U', face: 'https://i0/face.jpg' } } };
      }
      if (url.includes('/x/relation/stat')) {
        return { payload: { code: 0, data: { follower: 1342958 } } };
      }
      if (url.includes('/x/space/arc/search')) {
        return {
          payload: {
            code: 0,
            data: {
              list: {
                vlist: [
                  {
                    bvid: 'BV1cPgN6GE3m',
                    title: '深夜找主厨私订了一餐豪华板前料理',
                    pic: 'https://i0/cover.jpg',
                    created: 1755342000
                  }
                ]
              }
            }
          }
        };
      }
      return { payload: { code: -404, message: 'not found' } };
    });

    const result = await fetchBilibili({ uid: '1244310984' });
    expect(result.uid).toBe('1244310984');
    expect(result.name).toBe('温油辣辣U');
    expect(result.avatarUrl).toBe('https://i0/face.jpg');
    expect(result.followerCount).toBe(1342958);
    expect(result.platformUrl).toBe('https://space.bilibili.com/1244310984');
    expect(result.latestVideo).toMatchObject({
      bvid: 'BV1cPgN6GE3m',
      title: '深夜找主厨私订了一餐豪华板前料理',
      coverUrl: 'https://i0/cover.jpg',
      publishedAt: 1755342000000
    });
  });

  it('按 BVid 解析视频并回填作者', async () => {
    setHttps((url) => {
      if (url.includes('/x/web-interface/view')) {
        return {
          payload: {
            code: 0,
            data: {
              bvid: 'BV1gpba6UEDg',
              title: '被5000名云南人操控的昆明之行',
              pic: 'https://i0/vcover.jpg',
              pubdate: 1755421200,
              owner: { mid: '99157282', name: '盗月社食遇记', face: 'https://i0/dface.jpg' },
              stat: { view: 506723 }
            }
          }
        };
      }
      if (url.includes('/x/space/acc/info')) {
        return { payload: { code: 0, data: { name: '盗月社食遇记', face: 'https://i0/dface.jpg' } } };
      }
      if (url.includes('/x/relation/stat')) {
        return { payload: { code: 0, data: { follower: 8432727 } } };
      }
      return { payload: { code: -404, message: 'not found' } };
    });

    const result = await fetchBilibili({ bvid: 'BV1gpba6UEDg' });
    expect(result.uid).toBe('99157282');
    expect(result.name).toBe('盗月社食遇记');
    expect(result.followerCount).toBe(8432727);
    expect(result.latestVideo).toMatchObject({
      bvid: 'BV1gpba6UEDg',
      title: '被5000名云南人操控的昆明之行',
      coverUrl: 'https://i0/vcover.jpg',
      viewCount: 506723,
      publishedAt: 1755421200000
    });
  });

  it('412 风控触发重试并最终抛错', async () => {
    setHttps(() => ({ payload: { code: -412 }, status: 412 }));
    await expect(fetchBilibili({ uid: '1' })).rejects.toThrow();
    expect(requestMock).toHaveBeenCalledTimes(3);
  });
});
