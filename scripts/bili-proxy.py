#!/usr/bin/env python3
"""本地 B站 代理，供 web-admin 的「B站一键采集 / 批量导入博主」使用。

## 当前为什么必须用本地代理
云端爬虫（cloudfunctions/admin-catalog/src/bilibili-fetch.ts）因云函数出站 IP 属
共享机房网段、被 B 站风控（412 / -412 / -799），目前**不可用**。管理后台已改为
只调用本代理，不再回退云函数。若要让「云端」可用，需自备一台固定公网 IP、
未被风控的服务器，把本脚本部署上去，再把后台「代理设置」指向它。
完整说明见 docs/bilibili-capture.md。

## 用法（详细步骤见 docs/bilibili-capture.md）
仅依赖 Python 标准库（无需 pip install）。启动：
    python scripts/bili-proxy.py            # 默认监听 0.0.0.0:9090
    python scripts/bili-proxy.py --port 8080
然后在 web-admin 的「B站一键采集」页顶部「代理设置」填 http://localhost:9090 并保存，
可用「测试」按钮探测连通性。地址存在浏览器 localStorage（键 bili_proxy_url）。

⚠️ 本代理无鉴权，仅限本机/内网/临时隧道使用，不要长期暴露在公网。

接口：
    GET /fetch?uid=123            -> { ok:true, data:{ uid,name,avatarUrl,followerCount,platformUrl,latestVideo? } }
    GET /fetch?bvid=BVxxxx        -> 同上（以视频作者身份返回）
    GET /upload-image?url=<图片地址>&dir=bloggers -> { ok:true, data:{ base64, contentType, size } }
    GET /fetch-image?url=<图片地址>                -> 直接返回图片字节

⚠️ 使用限制（务必阅读仓库根目录的 DISCLAIMER.md）：
本脚本仅作为「对接公开 Web 接口」的技术示例随项目归档开源。
不得用于大规模自动化抓取、商业转售，或绕开平台风控与访问控制；
必须遵守哔哩哔哩用户协议与适用法律。作者不授权、不鼓励任何违规用法，
使用产生的责任由使用者自行承担。
"""
import base64
import hashlib
import json
import os
import sys
import time
import threading
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "9090"))

BILI = "https://api.bilibili.com"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
REFERER = "https://www.bilibili.com"

_MIXIN_ENC = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
               33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61,
               26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52]

_wbi_lock = threading.Lock()
_wbi_keys = None


def bili_get(path, params=None, headers=None):
    url = BILI + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req_headers = {"User-Agent": UA, "Referer": REFERER, "Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    if isinstance(payload, dict) and payload.get("code", 0) != 0:
        raise RuntimeError("B站接口返回错误 code=%s message=%s" % (payload.get("code"), payload.get("message")))
    return payload


def get_mixin_key(orig):
    return "".join(orig[i] for i in _MIXIN_ENC[:32])


def get_wbi_keys():
    global _wbi_keys
    with _wbi_lock:
        if _wbi_keys is not None:
            return _wbi_keys
        data = bili_get("/x/web-interface/nav")["data"]
        img = data["wbi_img"]["img_url"].split("/")[-1].split(".")[0]
        sub = data["wbi_img"]["sub_url"].split("/")[-1].split(".")[0]
        _wbi_keys = (img, sub)
        return _wbi_keys


def enc_wbi(params):
    img_key, sub_key = get_wbi_keys()
    mixin = get_mixin_key(img_key + sub_key)
    params = dict(params)
    params["wts"] = int(time.time())
    params = dict(sorted(params.items()))
    query = urllib.parse.urlencode(params)
    w_rid = hashlib.md5((query + mixin).encode()).hexdigest()
    return query + "&w_rid=" + w_rid


def fetch_user(uid):
    info = bili_get("/x/space/acc/info", {"mid": uid})["data"]
    stat = bili_get("/x/relation/stat", {"vmid": uid})["data"]
    mid = info.get("mid", uid)
    result = {
        "uid": str(mid),
        "name": info.get("name", ""),
        "avatarUrl": info.get("face", ""),
        "followerCount": int(stat.get("follower", 0)),
        "platformUrl": "https://space.bilibili.com/%s" % mid,
    }
    try:
        query = enc_wbi({"mid": mid, "ps": 1, "pn": 1, "order": "pubdate", "web_location": "333.1007"})
        arc = bili_get("/x/space/arc/search?" + query)["data"]
        v = arc["list"]["vlist"][0]
        result["latestVideo"] = {
            "bvid": v.get("bvid", ""),
            "title": v.get("title", ""),
            "coverUrl": v.get("pic", ""),
            "publishedAt": int(v.get("created", 0)),
            "viewCount": int(v.get("play", 0)),
        }
    except Exception:
        pass
    return result


def fetch_by_bvid(bvid):
    view = bili_get("/x/web-interface/view", {"bvid": bvid})["data"]
    owner = view.get("owner", {})
    stat = view.get("stat", {})
    mid = owner.get("mid", "")
    return {
        "uid": str(mid),
        "name": owner.get("name", ""),
        "avatarUrl": owner.get("face", ""),
        "followerCount": 0,
        "platformUrl": "https://space.bilibili.com/%s" % mid,
        "latestVideo": {
            "bvid": view.get("bvid", bvid),
            "title": view.get("title", ""),
            "coverUrl": view.get("pic", ""),
            "publishedAt": int(view.get("pubdate", 0)),
            "viewCount": int(stat.get("view", 0)),
        },
    }


def do_fetch(uid=None, bvid=None):
    if uid:
        return fetch_user(uid)
    if bvid:
        return fetch_by_bvid(bvid)
    raise ValueError("uid 或 bvid 必填")


def do_upload_image(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": REFERER})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
        content_type = resp.headers.get("Content-Type", "application/octet-stream")
    # 压缩：若已安装 Pillow，则缩放到最长边 256px 并转 JPEG（质量 85），减小上传体积
    try:
        from io import BytesIO
        from PIL import Image

        img = Image.open(BytesIO(raw)).convert("RGB")
        max_side = 256
        if max(img.size) > max_side:
            scale = max_side / float(max(img.size))
            img = img.resize((int(img.size[0] * scale), int(img.size[1] * scale)))
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=85)
        raw = buf.getvalue()
        content_type = "image/jpeg"
    except Exception:
        pass
    return {
        "base64": base64.b64encode(raw).decode("ascii"),
        "contentType": content_type,
        "size": len(raw),
    }


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        try:
            if parsed.path == "/fetch":
                uid = qs.get("uid", [None])[0]
                bvid = qs.get("bvid", [None])[0]
                self._json(200, {"ok": True, "data": do_fetch(uid=uid, bvid=bvid)})
            elif parsed.path == "/upload-image":
                url = qs.get("url", [None])[0]
                if not url:
                    raise ValueError("url 必填")
                self._json(200, {"ok": True, "data": do_upload_image(url)})
            elif parsed.path == "/fetch-image":
                url = qs.get("url", [None])[0]
                if not url:
                    raise ValueError("url 必填")
                self._fetch_image(url)
            else:
                self._json(404, {"ok": False, "error": "not found"})
        except Exception as e:
            self._json(500, {"ok": False, "error": str(e)})

    def _fetch_image(self, url):
        """代理获取图片并加 CORS 头，解决 B站 头像防盗链"""
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": REFERER})
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw = resp.read()
                content_type = resp.headers.get("Content-Type", "image/jpeg")
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
        except Exception as e:
            self._json(500, {"ok": False, "error": f"图片获取失败: {e}"})

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = PORT
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
    print("B站本地代理已启动: http://localhost:%d" % port)
    ThreadingHTTPServer((HOST, port), Handler).serve_forever()
