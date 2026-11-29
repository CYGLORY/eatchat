'use strict';

const cloud = require('wx-server-sdk');
const crypto = require('crypto');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// AK 与 SK 一律通过云函数环境变量注入，不写进代码仓库（公开仓库尤其如此）
const BAIDU_MAP_AK = process.env.BAIDU_MAP_AK || '';
const BAIDU_MAP_SK = process.env.BAIDU_MAP_SK || '';
const BASE_URL = 'https://api.map.baidu.com';

/**
 * 百度地图 API 代理云函数
 * 解决浏览器端 CORS 限制，服务端转发请求到百度地图 API
 * AK 开启了 SN 签名校验：sn = md5(urlencode(path?params) + sk)
 * 签名字符串中参数的顺序、编码必须与实际请求完全一致
 *
 * event.action: 'search' | 'detail'
 * event.query: 检索关键词（search 时必填）
 * event.region: 城市名（search 时必填）
 * event.uid: 地点 UID（detail 时必填）
 */

/**
 * 百度 SN 签名用的参数编码：RFC3986 percent-encoding。
 *
 * 为什么不能直接用 encodeURIComponent：它会保留 ! ' ( ) * 这五个子分隔符，
 * 而百度服务端按 RFC3986 处理，导致这些字符出现在参数值里时 sn 校验失败。
 * 已实测复现：query = "外婆家(西湖断桥店)" → status 211「APP SN校验失败」。
 *
 * 受控实验结论（对真实接口逐个变体发送同一查询）：
 *   参数值 encodeURIComponent（括号不编码）        → 211 失败
 *   参数值原样参与 sn                              → 211 失败
 *   参数值 RFC3986（括号编码为 %28/%29）           → status 0 成功
 * 且「参与 sn 计算的字符串」与「实际请求的 URL」必须使用同一套编码。
 */
function encodeParameter(value) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase()
  );
}

function signedUrl(path, params) {
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeParameter(v)}`)
    .join('&');
  const target = `${path}?${query}`;
  const sn = crypto
    .createHash('md5')
    .update(`${encodeURIComponent(target)}${BAIDU_MAP_SK}`)
    .digest('hex');
  return `${BASE_URL}${target}&sn=${sn}`;
}

/**
 * 返回体形状：{ ok: boolean, ... }
 *
 * ⚠️ 绝不能用 `code` 作为业务字段名！
 * @cloudbase/js-sdk 的 callFunction 内部有一行 `if (A.code) return reject(A)`：
 * 只要返回体里 `code` 为真值（包括字符串 'OK'），SDK 就会把**成功的业务响应**
 * 误判为错误信封，只把 `{ requestId, code, message }` 交给调用方、丢掉真正的业务数据。
 * 实测症状：web-admin 报「云函数返回异常（baidu-maps-proxy）」，且 message 为 undefined，
 * 而同一函数用 CLI 调用完全正常（CLI 不走 SDK 那层）。
 */
exports.main = async (event) => {
  const { action } = event;

  try {
    if (action === 'search') {
      const { query, region = '杭州' } = event;
      if (!query) {
        return { ok: false, message: 'query is required', results: [] };
      }

      const url = signedUrl('/place/v2/search', {
        query,
        region,
        scope: '1',
        page_size: '5',
        output: 'json',
        ak: BAIDU_MAP_AK,
      });
      const res = await fetch(url);
      const data = await res.json();

      if (data.status !== 0) {
        return { ok: false, message: data.message || '百度地图检索失败', results: [] };
      }

      return { ok: true, results: data.results || [] };
    }

    if (action === 'detail') {
      const { uid } = event;
      if (!uid) {
        return { ok: false, message: 'uid is required', result: null };
      }

      const url = signedUrl('/place/v2/detail', {
        uid,
        scope: '2',
        output: 'json',
        ak: BAIDU_MAP_AK,
      });
      const res = await fetch(url);
      const data = await res.json();

      if (data.status !== 0) {
        return { ok: false, message: data.message || '百度地图详情获取失败', result: null };
      }

      return { ok: true, result: data.result || null };
    }

    return { ok: false, message: `Unknown action: ${action}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '代理请求失败' };
  }
};
