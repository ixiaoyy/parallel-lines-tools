"""验收 CI loopback 静态容器的实际 HTTP 合同，不连接生产或自动跟随外站重定向。"""

import argparse
import hashlib
import json
import os
from html.parser import HTMLParser
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request


ROOT = Path(__file__).resolve().parent.parent
TITLE = "平行线工具箱"
MAX_RESPONSE = 2 * 1024 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """请求必须在本次 loopback 容器完成；任何重定向都交给状态检查显式失败。"""

    def redirect_request(self, request, file, code, message, headers, new_url):
        return None


class EntryResources(HTMLParser):
    """从实际 HTML 收集脚本、样式与 CSP，避免只拿假定文件名测试路由。"""

    def __init__(self):
        super().__init__()
        self.scripts = []
        self.styles = []
        self.csp = None

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "script" and values.get("src"):
            self.scripts.append(values["src"])
        if tag == "link" and values.get("rel") == "stylesheet" and values.get("href"):
            self.styles.append(values["href"])
        if tag == "meta" and values.get("http-equiv", "").lower() == "content-security-policy":
            self.csp = values.get("content")


def require(condition, message):
    """HTTP 或文件合同不符时立即失败，不用默认值把真实失败包装成成功。"""
    if not condition:
        raise RuntimeError(message)


def media_type(headers):
    """保留 MIME 的语义部分，允许服务器附带 charset。"""
    return headers.get("Content-Type", "").split(";", 1)[0].strip().lower()


def assert_cache(headers, immutable):
    """入口/许可/错误不得长缓存；只有成功指纹资源按约定 immutable。"""
    value = headers.get("Cache-Control", "").lower()
    if immutable:
        require("immutable" in value and "max-age=31536000" in value, f"Missing immutable cache policy: {value}")
    else:
        require("no-store" in value and "immutable" not in value, f"Expected no-store cache policy: {value}")


class StaticHTTP:
    """对固定 CI 容器做少量有界请求；代理与自动重定向均禁用。"""

    def __init__(self, base_url):
        base = urllib.parse.urlsplit(base_url)
        require(base.scheme == "http" and base.hostname in {"127.0.0.1", "localhost", "::1"}, "Only the CI loopback HTTP service is allowed")
        require(base.port == 5180 and not base.username and not base.password and not base.query and not base.fragment and base.path in {"", "/"}, "CI service must be loopback port 5180 without credentials or a URL suffix")
        self.base = base_url.rstrip("/")
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        self.requests = 0

    def request(self, relative, method="GET", headers=None, data=None):
        require(relative.startswith("/") and not relative.startswith("//"), "Only root-relative CI URLs are allowed")
        request = urllib.request.Request(
            self.base + relative,
            method=method,
            data=data,
            headers={"Accept-Encoding": "identity", **(headers or {})},
        )
        self.requests += 1
        require(self.requests <= 40, "Static HTTP validation exceeded its request limit")
        try:
            response = self.opener.open(request, timeout=10)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read(MAX_RESPONSE + 1)
            require(len(body) <= MAX_RESPONSE, "Validation response exceeded 2 MiB; use HEAD or bounded Range for large files")
            return response.code, response.headers, body


def entry_path(resource):
    """入口引用必须为本站 assets，不替应用访问任何 CDN 或其他主机。"""
    value = urllib.parse.urlsplit(resource)
    require(not value.scheme and not value.netloc and value.path.startswith("/assets/") and not value.query and not value.fragment, f"Unexpected entry resource: {resource}")
    require(".." not in value.path.split("/"), f"Unsafe resource path: {resource}")
    return value.path


def cutout_assets(dist):
    """正式发行必须包含原始权重、同源运行模块和配套许可，不能静默降级为手动模式。"""
    lock = json.loads((ROOT / "scripts/cutout-model-lock.json").read_text(encoding="utf-8"))
    assets = dist / "assets"
    model = assets / ("isnet-" + lock["sha256"][:16] + ".onnx")
    require(model.stat().st_size == lock["bytes"], "IS-Net size mismatch")
    with model.open("rb") as stream:
        require(hashlib.file_digest(stream, "sha256").hexdigest() == lock["sha256"], "IS-Net digest mismatch")
    files = [(model, "application/octet-stream")]
    for ext, mime in (("wasm", "application/wasm"), ("mjs", "application/javascript")):
        runtime = list(assets.glob("ort-wasm-simd-threaded-*." + ext))
        require(len(runtime) == 1 and runtime[0].stat().st_size > 0, "Missing or ambiguous ONNX runtime: " + ext)
        files.append((runtime[0], mime))
    for name in ("NOTICE.txt", "ThirdPartyLicenses.json", "IMG-LY-AGPL.md", "DIS-LICENSE.md"):
        target = assets / ("cutout-" + name)
        require(target.read_bytes() == (ROOT / "licenses/cutout" / name).read_bytes(), "Mismatched cutout notice: " + name)
        files.append((target, None))
    return files


def check_image_entry(tools):
    """图片压缩仍须能从公开目录找到，但只推荐可直接使用的统一文件中心。"""
    centers = [entry for entry in tools if entry.get("url") == "/?view=files"]
    require(len(centers) == 1, "Expected exactly one file center in the toolbox index")
    center = centers[0]
    require(center.get("action") == "online" and "online" in center.get("formats", []), "File center is not an online tool")
    require("压缩图片" in center.get("keywords", []) and "压缩" in center.get("description", ""), "Missing image compression in file center")
    require(not any(urllib.parse.urlsplit(item["url"]).path.rstrip("/") == "/image-generic/compress" for item in tools),
            "Legacy compression route must not be in the published tool index")


def run_check(dist, base_url):
    """验证实际运行的静态站与本次 dist 一致；只对当前服务生效，不探测其他端口。"""
    require(dist.is_dir(), "Built dist is missing")
    receipt = json.loads((dist / "media-core-receipt.json").read_text(encoding="utf-8"))
    require(receipt.get("validation", {}).get("status") == "passed", "Media core validation is not passed")
    client = StaticHTTP(base_url)
    checks = []

    status, headers, body = client.request("/healthz")
    require(status == 200 and body == b"ok\n", "Static container health endpoint failed")
    assert_cache(headers, False)
    checks.append("healthz")

    status, headers, index = client.request("/")
    require(status == 200 and media_type(headers) == "text/html", "Homepage did not return HTML 200")
    require(re.search(r"<title>\s*平行线工具箱\s*</title>", index.decode("utf-8")), "Homepage title is incorrect")
    assert_cache(headers, False)
    parser = EntryResources()
    parser.feed(index.decode("utf-8"))
    require(parser.csp and "default-src 'self'" in parser.csp, "Entry HTML CSP was lost")
    require(parser.scripts and parser.styles, "Entry HTML does not reference built JS and CSS")
    checks.append("homepage-title-csp-no-store")

    for route in ("/converters/markdown-to-docx", "/image-generic/compress", "/?view=files"):
        status, headers, body = client.request(route)
        require(status == 200 and body == index and media_type(headers) == "text/html", f"SPA deep link did not return the actual entry: {route}")
        assert_cache(headers, False)
    checks.append("spa-deep-links")

    # 迁入工具的素材和来源说明必须实际可取，不能被 SPA 的 200 HTML 回退冒充。
    for file in (
        "tools/bead-pattern/pixel-example.svg",
        "tools/bead-pattern/portrait-example.png",
        "tools/bead-pattern/portrait-example.webp",
        "tools/bead-pattern/OPEN_SOURCE.md",
        "tools/bead-pattern/SOURCES.md",
        "tools/excel-formulas/excel-formula-practice.xlsx",
    ):
        expected = (dist / file).read_bytes()
        status, headers, body = client.request("/" + file)
        require(status == 200 and body == expected and bool(expected), f"Tool download did not return actual published bytes: {file}")
        assert_cache(headers, False)
    checks.append("migrated-tool-downloads")

    # 实际静态容器须将同批产物作为可跨域匿名读取的 JSON 返回，不能被 SPA 入口替代。
    status, headers, body = client.request(
        "/search-index.json", headers={"Origin": "https://pingxingxian.space"}
    )
    require(status == 200 and media_type(headers) == "application/json", "Tool search index did not return JSON 200")
    require(headers.get("Access-Control-Allow-Origin") == "*", "Desk cannot anonymously read the public toolbox index")
    require("no-cache" in headers.get("Cache-Control", "") and "immutable" not in headers.get("Cache-Control", ""), "Tool index must revalidate when a toolbox release changes")
    require(body == (dist / "search-index.json").read_bytes(), "Served search index differs from the built dist")
    search_index = json.loads(body)
    require(search_index.get("version") == 1 and isinstance(search_index.get("tools"), list), "Tool index schema is invalid")
    check_image_entry(search_index["tools"])
    checks.append("public-search-index-cors-revalidate")

    # 以同批构建文件校验规范地址，避免 SPA 首页的 200 被误判为落地页。
    for route in ("/time/time-zone-converter/", "/office/resume-optimizer/"):
        asset = dist / route.lstrip("/") / "index.html"
        if route.startswith("/office/") and not asset.exists():
            continue  # 未启用的工具维持既有 SPA 行为，但不会生成公开说明页或进入站点地图。
        status, headers, body = client.request(route)
        require(status == 200 and media_type(headers) == "text/html", f"Public landing HTTP contract failed: {route}")
        require(body == asset.read_bytes(), f"Public landing served wrong HTML: {route}")
        require(f'rel="canonical" href="https://tools.pingxingxian.space{route}"'.encode() in body, f"Wrong canonical: {route}")
        status, headers, _ = client.request(route.rstrip("/"))
        require(status in {301, 308} and headers.get("Location") == route, f"Public landing alias does not redirect: {route}")
    status, headers, body = client.request("/sitemap.xml")
    require(status == 200 and media_type(headers) in {"application/xml", "text/xml"}, "Public sitemap XML failed")
    require(body == (dist / "sitemap.xml").read_bytes(), "Sitemap differs from built dist")
    checks.append("public-search-landings-and-sitemap")

    assets = [(entry_path(parser.scripts[0]), "application/javascript"), (entry_path(parser.styles[0]), "text/css")]
    mjs = sorted((dist / "assets").glob("*.mjs"))
    if mjs:
        assets.append(("/assets/" + mjs[0].name, "application/javascript"))
    wasm = sorted((dist / "assets").glob("*.wasm"))
    require(wasm, "Built dist has no local WASM asset")
    # 自建核心先于可能存在的其他解码器 WASM，实际文件名由当前 dist 得出。
    core_wasm = next((file for file in wasm if file.name.startswith("ffmpeg-core-")), None)
    require(core_wasm is not None, "The validated media core WASM asset is missing; no other decoder may substitute for it")
    assets.append(("/assets/" + core_wasm.name, "application/wasm"))
    for url, mime in assets:
        status, headers, body = client.request(url, method="HEAD")
        require(status == 200 and media_type(headers) == mime, f"Wrong resource status/MIME: {url}")
        local = dist / url.lstrip("/")
        require(local.is_file() and int(headers.get("Content-Length", "-1")) == local.stat().st_size and not body, f"Resource size/HEAD contract differs from dist: {url}")
        assert_cache(headers, True)
        require(headers.get("X-Content-Type-Options", "").lower() == "nosniff", f"Missing nosniff: {url}")
    checks.append("actual-js-css-wasm-mime-immutable" + ("-mjs" if mjs else "-mjs-not-present"))

    status, headers, body = client.request("/assets/" + core_wasm.name, headers={"Range": "bytes=0-7"})
    require(status == 206 and len(body) == 8 and body.startswith(b"\0asm") and media_type(headers) == "application/wasm", "WASM Range did not return a valid local binary prefix")
    require(headers.get("Content-Range") == f"bytes 0-7/{core_wasm.stat().st_size}", "WASM Content-Range is incorrect")
    assert_cache(headers, True)
    checks.append("wasm-range-206")

    if os.environ.get("TOOLBOX_REQUIRE_CUTOUT") == "1":
        for file, mime in cutout_assets(dist):
            status, headers, _ = client.request("/assets/" + file.name, method="HEAD")
            require(status == 200 and int(headers.get("Content-Length", "-1")) == file.stat().st_size,
                    "Incomplete cutout asset: " + file.name)
            require(media_type(headers) != "text/html" and (not mime or media_type(headers) == mime),
                    "Incorrect cutout MIME: " + file.name)
        checks.append("cutout-pinned-model-runtime-and-notices")

    for filename, mime in (("THIRD_PARTY_NOTICES.txt", "text/plain"),):
        local = dist / filename
        require(local.is_file() and local.stat().st_size > 0, f"Missing delivery material: {filename}")
        status, headers, body = client.request("/" + filename, method="HEAD")
        require(status == 200 and media_type(headers) == mime and int(headers.get("Content-Length", "-1")) == local.stat().st_size, f"Notice HTTP contract failed: {filename}")
        assert_cache(headers, False)
    checks.append("third-party-notice")

    served = {}
    for filename in ("media-core-receipt.json", "release-components.json"):
        status, headers, body = client.request("/" + filename)
        require(status == 200 and media_type(headers) == "application/json", f"Metadata HTTP contract failed: {filename}")
        assert_cache(headers, False)
        served[filename] = json.loads(body.decode("utf-8"))
    require(served["media-core-receipt.json"] == receipt, "Served media receipt differs from the built dist")
    components = served["release-components.json"]
    require(isinstance(components, list), "Release component list is invalid")
    require(any(isinstance(item, dict) and item.get("name") == "@parallellines/media-core" and item.get("version") == receipt.get("version") for item in components), "Validated self-built media core is missing from release components")
    require(not any(isinstance(item, dict) and item.get("name") == "@ffmpeg/core" for item in components), "Legacy npm media core is still bundled")
    checks.append("validated-new-core-without-legacy-core")

    for url in ("/assets/__deployment-missing-AbCd1234.js", "/__deployment-missing.zip"):
        status, headers, body = client.request(url)
        require(status == 404 and TITLE.encode() not in body, f"Missing resource was replaced by SPA HTML: {url}")
        assert_cache(headers, False)
    checks.append("missing-resources-404-no-store")
    status, headers, body = client.request("/", method="POST", data=b"CI static boundary fixture")
    require(status == 405, "Static service unexpectedly accepted POST")
    assert_cache(headers, False)
    checks.append("post-405")
    return {"status": "passed", "baseURL": base_url, "requests": client.requests, "coreVersion": receipt.get("version"), "checks": checks}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:5180")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    arguments = parser.parse_args()
    print(json.dumps(run_check(arguments.dist.resolve(), arguments.base_url), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
