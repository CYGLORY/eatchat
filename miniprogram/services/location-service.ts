import type { Coordinate } from '../models/store';
import { RepositoryError } from './repositories/errors';

interface LocationSuccess {
  latitude: number;
  longitude: number;
}

interface LocationFailure {
  errMsg: string;
}

interface LocationOptions {
  type: 'gcj02';
  success(result: LocationSuccess): void;
  fail(error: LocationFailure): void;
}

interface LocationPermissionState {
  userFuzzyLocation?: boolean;
}

interface LocationPermissionOptions {
  success(result: LocationPermissionState): void;
  fail(error: LocationFailure): void;
}

export type GetFuzzyLocationAdapter = (options: LocationOptions) => void;
export type GetSettingAdapter = (options: LocationPermissionOptions) => void;
export type OpenSettingAdapter = (options: LocationPermissionOptions) => void;

const wxGetFuzzyLocation: GetFuzzyLocationAdapter = (options) => {
  wx.getFuzzyLocation(options);
};

const wxGetSetting: GetSettingAdapter = (options) => {
  wx.getSetting({
    success: ({ authSetting }) =>
      options.success({ userFuzzyLocation: authSetting['scope.userFuzzyLocation'] }),
    fail: ({ errMsg }) => options.fail({ errMsg })
  });
};

const wxOpenSetting: OpenSettingAdapter = (options) => {
  wx.openSetting({
    success: ({ authSetting }) =>
      options.success({ userFuzzyLocation: authSetting['scope.userFuzzyLocation'] }),
    fail: ({ errMsg }) => options.fail({ errMsg })
  });
};

export class LocationService {
  constructor(
    private readonly getFuzzyLocation: GetFuzzyLocationAdapter = wxGetFuzzyLocation,
    private readonly getSetting: GetSettingAdapter = wxGetSetting,
    private readonly openSetting: OpenSettingAdapter = wxOpenSetting
  ) {}

  locate(): Promise<Coordinate> {
    return new Promise((resolve, reject) => {
      this.getFuzzyLocation({
        type: 'gcj02',
        success: ({ latitude, longitude }) => resolve({ latitude, longitude }),
        fail: ({ errMsg }) => {
          const denied = /auth deny|authorize|permission|privacy|not authorized|scope|未授权|api is not authorized/i.test(
            errMsg
          );
          reject(
            denied
              ? new RepositoryError('PERMISSION', '定位权限未开启，可继续浏览默认城市')
              : new RepositoryError('UNAVAILABLE', '暂时无法定位，请稍后重试')
          );
        }
      });
    });
  }

  recoverPermission(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      this.getSetting({
        success: ({ userFuzzyLocation }) => {
          if (userFuzzyLocation === true) {
            resolve(true);
            return;
          }

          this.openSetting({
            success: (state) => resolve(state.userFuzzyLocation === true),
            fail: () =>
              reject(new RepositoryError('UNAVAILABLE', '暂时无法打开定位设置，请稍后重试'))
          });
        },
        fail: () =>
          reject(new RepositoryError('UNAVAILABLE', '暂时无法检查定位权限，请稍后重试'))
      });
    });
  }
}

export const locationService = new LocationService();
