import { RepositoryError } from './repositories/errors';

export interface StorageAdapter {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
  remove(key: string): void;
}

export class WxStorageAdapter implements StorageAdapter {
  get<T>(key: string): T | undefined {
    try {
      const value: unknown = wx.getStorageSync(key);
      return value === '' ? undefined : (value as T);
    } catch {
      throw new RepositoryError('STORAGE', '本地数据读取失败，请重试');
    }
  }

  set<T>(key: string, value: T): void {
    try {
      wx.setStorageSync(key, value);
    } catch {
      throw new RepositoryError('STORAGE', '收藏保存失败，请重试');
    }
  }

  remove(key: string): void {
    try {
      wx.removeStorageSync(key);
    } catch {
      throw new RepositoryError('STORAGE', '本地数据清理失败，请重试');
    }
  }
}
