#!/usr/bin/env python3
"""
Photo library and labeler for the website. Runs on your computer and opens in your browser.

    py tools/label_photos.py

1. Add folders of original photos. They are never renamed or modified.
2. Select photos and set, independently of each other:
     location   search a place name, paste coordinates, or drop a pin on the map
     subjects   wildlife, people, landscape, ...
     galleries  Featured / All Work  (Featured photos are always in All Work too)
3. Photos in a gallery get web copies (640 / 1280 / 2560 px WebP, EXIF removed)
   and are listed in tags.json. Photos in no gallery are never published.
4. Press Publish to upload the website folder to Cloudflare Pages.

Files, in <home>/Nextcloud/website_portfolio:
    library.json   PRIVATE: all labels plus the paths to your originals (never uploaded)
    site/          exactly what gets published
        photos/<id>-640.webp, <id>-1280.webp, <id>-2560.webp
        tags.json  the public photo list the website reads
        _headers   lets the website (on GitHub Pages) read tags.json from Cloudflare

Local settings (outside the repo): %LOCALAPPDATA%/photo-labeler/config.json
    {"cloudflare_project": "...", "website_dir": "...", "carto_key": "..."}

Requires: Pillow. Publishing also needs Node.js (it runs Cloudflare's wrangler).
"""

import copy
import hashlib
import io
import json
import os
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

try:
    from PIL import Image, ImageOps
except ImportError:
    sys.exit("Pillow is required:  py -m pip install Pillow")

Image.MAX_IMAGE_PIXELS = 300_000_000  # allow big panoramas

# ============================================================================
# SETTINGS
# ============================================================================

APP_DIR = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / ".local" / "share")) / "photo-labeler"
CONFIG_PATH = APP_DIR / "config.json"
THUMB_CACHE = APP_DIR / "thumbs"
HTML_PATH = Path(__file__).with_name("label_photos.html")


def load_config():
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


CONFIG = load_config()
WEBSITE_DIR = Path(os.environ.get("PHOTO_LABELER_WEBSITE_DIR") or CONFIG.get("website_dir")
                   or (Path.home() / "Nextcloud" / "website_portfolio"))
LIBRARY_PATH = WEBSITE_DIR / "library.json"
SITE_DIR = WEBSITE_DIR / "site"
PHOTOS_DIR = SITE_DIR / "photos"
HELD_DIR = WEBSITE_DIR / "held"   # private: copies of out-of-gallery photos whose original is gone
DEFAULT_PROJECT = "maximillian-may-photos"
DEFAULT_SITE_URL = "https://mccarthurmay.github.io/maximillian-may/photography.html"  # the portfolio (GitHub Pages)

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"}
SIZES = [640, 1280, 2560]                       # long edge, px
QUALITY = {640: 80, 1280: 80, 2560: 85}         # WebP quality; the lightbox copy gets a little more
SUBJECTS = ["wildlife", "people", "landscape", "architecture", "sports", "conservation", "plants"]
GALLERIES = ["featured", "all"]                 # shown as "Featured" and "All Work"

TOKEN = secrets.token_urlsafe(18)
USER_AGENT = "photo-labeler/1.0 (personal photo tool)"


# Home page of the photo host (site/index.html): a plain preview of what's published, so the
# deploy link doesn't open a 404. It reads tags.json, so it always matches its own publish.
PREVIEW_PAGE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Published photos</title>
<style>
  body { margin: 0; padding: 24px; background: #16171a; color: #e8e8ea; font: 14px/1.4 system-ui, sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { color: #9a9ca3; margin: 0 0 18px; }
  #g { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
  a { display: block; color: inherit; text-decoration: none; background: #0f1012; border-radius: 6px; overflow: hidden; }
  img { display: block; width: 100%; aspect-ratio: 3 / 2; object-fit: cover; background: #222; }
  span { display: block; padding: 6px 8px; font-size: 12px; color: #9a9ca3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style></head>
<body><h1>Published photos</h1><p id="info">Loading…</p><div id="g"></div>
<script>
fetch("tags.json", { cache: "no-cache" }).then(r => r.json()).then(d => {
  const names = { featured: "Featured", all: "All Work" };
  document.getElementById("info").textContent =
    `${d.photos.length} photo${d.photos.length === 1 ? "" : "s"} · published ${new Date(d.generated).toLocaleString()}`;
  for (const p of d.photos) {
    const a = document.createElement("a");
    a.href = `${p.path}-2560.webp`; a.target = "_blank";
    const img = document.createElement("img");
    img.src = `${p.path}-640.webp`; img.loading = "lazy"; img.alt = "";
    const cap = document.createElement("span");
    cap.textContent = [p.galleries.includes("featured") ? "★ Featured" : "All Work", p.place].filter(Boolean).join(" · ");
    a.append(img, cap);
    document.getElementById("g").append(a);
  }
}).catch(e => { document.getElementById("info").textContent = "Could not load tags.json: " + e; });
</script></body></html>
"""


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    if isinstance(data, str):
        data = data.encode("utf-8")
    tmp.write_bytes(data)
    # Nextcloud (or antivirus) can hold the file open for a moment while syncing it, and
    # Windows then refuses the replace (WinError 5 / 32). Wait a little and try again.
    for attempt in range(8):  # up to ~2 s
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(0.25)


# ============================================================================
# PHOTO FILES: ids, metadata, web copies
# ============================================================================

def quick_id(path, size):
    """Short id from the file's contents (size + first/last 256 KB).
    The same photo keeps its id when moved or renamed."""
    chunk = 256 * 1024
    h = hashlib.sha1(str(size).encode())
    with open(path, "rb") as f:
        h.update(f.read(chunk))
        if size > 2 * chunk:
            f.seek(-chunk, os.SEEK_END)
            h.update(f.read(chunk))
    return h.hexdigest()[:12]


def _ratio(v):
    try:
        return float(v)
    except Exception:
        return None


def read_metadata(path):
    """Dimensions (as displayed), date taken, camera settings and camera GPS."""
    meta = {"width": None, "height": None, "taken": None, "camera": {}, "exif_gps": None}
    with Image.open(path) as im:
        w, h = im.size
        exif = im.getexif()
        if exif.get(0x0112, 1) in (5, 6, 7, 8):  # rotated 90°
            w, h = h, w
        meta["width"], meta["height"] = w, h
        sub = exif.get_ifd(0x8769)

        taken = sub.get(0x9003) or exif.get(0x0132)
        if taken:
            try:
                meta["taken"] = datetime.strptime(str(taken).strip().rstrip("\x00"), "%Y:%m:%d %H:%M:%S").isoformat()
            except ValueError:
                pass

        cam = {}
        make = str(exif.get(0x010F, "")).strip().rstrip("\x00")
        model = str(exif.get(0x0110, "")).strip().rstrip("\x00")
        if model:
            cam["camera"] = model if (not make or model.startswith(make)) else f"{make} {model}"
        lens = str(sub.get(0xA434, "")).strip().rstrip("\x00")
        if lens:
            cam["lens"] = lens
        focal = _ratio(sub.get(0x920A))
        if focal:
            cam["focal_length"] = f"{focal:g}"
        fnum = _ratio(sub.get(0x829D))
        if fnum:
            cam["aperture"] = f"{round(fnum, 1):g}"
        exposure = _ratio(sub.get(0x829A))
        if exposure:
            cam["shutter_speed"] = f"{exposure:g}s" if exposure >= 1 else f"1/{round(1 / exposure)}s"
        iso = sub.get(0x8827)
        if iso:
            cam["iso"] = str(iso[0] if isinstance(iso, tuple) else iso)
        meta["camera"] = cam

        gps = exif.get_ifd(0x8825)
        if gps and 2 in gps and 4 in gps:
            try:
                def dms(v):
                    d, m, s = (float(x) for x in v)
                    return d + m / 60 + s / 3600
                lat, lon = dms(gps[2]), dms(gps[4])
                if str(gps.get(1, "N")).upper().startswith("S"):
                    lat = -lat
                if str(gps.get(3, "E")).upper().startswith("W"):
                    lon = -lon
                if (lat, lon) != (0.0, 0.0) and -90 <= lat <= 90 and -180 <= lon <= 180:
                    meta["exif_gps"] = [round(lat, 6), round(lon, 6)]
            except Exception:
                pass
    return meta


def copy_path(pid, size, folder=None):
    return (folder or PHOTOS_DIR) / f"{pid}-{size}.webp"


def has_copies(pid, folder=None):
    return all(copy_path(pid, s, folder).exists() for s in SIZES)


def move_copies(pid, src, dst):
    """Move a photo's web copies between site/photos (published) and held/ (private).
    Used when a photo's original is gone, so its copies are the only image left."""
    dst.mkdir(parents=True, exist_ok=True)
    for s in SIZES:
        os.replace(copy_path(pid, s, src), copy_path(pid, s, dst))


def delete_copies(pid):
    for s in SIZES:
        try:
            copy_path(pid, s).unlink()
        except FileNotFoundError:
            pass


def open_oriented(path, longest):
    """Open a photo upright, decoding big JPEGs at reduced scale when that's enough."""
    im = Image.open(path)
    w, h = im.size
    scale = longest / max(w, h)
    if scale < 1:
        im.draft("RGB", (max(1, int(w * scale) + 1), max(1, int(h * scale) + 1)))
    icc = im.info.get("icc_profile")
    im = ImageOps.exif_transpose(im)
    if im.mode not in ("RGB", "L"):
        im = im.convert("RGB")
    return im, icc


def make_copies(pid, source):
    """Write the 2560/1280/640 WebP copies. No EXIF is written; the colour profile is kept."""
    PHOTOS_DIR.mkdir(parents=True, exist_ok=True)
    im, icc = open_oriented(source, SIZES[-1])
    current = im
    for size in sorted(SIZES, reverse=True):
        img = current.copy()
        img.thumbnail((size, size), Image.LANCZOS)  # never upscales
        out = copy_path(pid, size)
        tmp = out.with_name(out.name + ".tmp")
        opts = {"quality": QUALITY[size], "method": 5}
        if icc:
            opts["icc_profile"] = icc
        img.save(tmp, "WEBP", **opts)
        os.replace(tmp, out)
        current = img


def thumb_bytes(pid, source, size):
    """Grid/preview image for the labeler: the web copy if it exists, else a cached JPEG."""
    want = 640 if size <= 640 else 2560
    for folder in (PHOTOS_DIR, HELD_DIR):
        if copy_path(pid, want, folder).exists():
            return copy_path(pid, want, folder).read_bytes(), "image/webp"
    cached = THUMB_CACHE / f"{pid}-{size}.jpg"
    if cached.exists():
        return cached.read_bytes(), "image/jpeg"
    im, _ = open_oriented(source, size)
    im.thumbnail((size, size))
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=82)
    atomic_write(cached, buf.getvalue())
    return buf.getvalue(), "image/jpeg"


# ============================================================================
# PLACES: name -> coordinates (search) and coordinates -> name (reverse)
# ============================================================================
# Photon (OpenStreetMap data, made for search-as-you-type) first, Nominatim as
# a fallback; Nominatim for reverse lookups. Free, no key. Only the typed text
# or the coordinates are sent.

_search_cache, _reverse_cache = {}, {}
_nominatim_lock = threading.Lock()
_nominatim_last = [0.0]


def http_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)


def nominatim(path, params):
    with _nominatim_lock:  # their usage policy: at most 1 request per second
        wait = 1.1 - (time.time() - _nominatim_last[0])
        if wait > 0:
            time.sleep(wait)
        try:
            return http_json(f"https://nominatim.openstreetmap.org/{path}?" + urlencode(params))
        finally:
            _nominatim_last[0] = time.time()


def join_unique(parts):
    out = []
    for p in parts:
        if p and p not in out:
            out.append(p)
    return ", ".join(out)


def place(name, state, country, lat, lon, detail="", kind=""):
    return {
        "name": name, "detail": detail, "kind": kind,
        "label": join_unique([name, state, country]),  # what gets stored and shown
        "country": country or "", "lat": lat, "lon": lon,
    }


def search_places(q, bias=None):
    q = " ".join(q.split())[:200]
    if len(q) < 2:
        return []
    key = (q.lower(), bias)
    if key in _search_cache:
        return _search_cache[key]
    results = []
    try:
        params = {"q": q, "limit": 10, "lang": "en"}
        if bias:
            params["lat"], params["lon"] = bias
        for f in http_json("https://photon.komoot.io/api/?" + urlencode(params)).get("features", []):
            p = f.get("properties", {})
            lon, lat = f["geometry"]["coordinates"]
            name = p.get("name") or p.get("city") or p.get("state") or p.get("country")
            if name:
                detail = join_unique([x for x in (p.get("city"), p.get("county"), p.get("state"), p.get("country")) if x != name])
                results.append(place(name, p.get("state"), p.get("country"), lat, lon, detail,
                                     (p.get("osm_value") or p.get("type") or "").replace("_", " ")))
    except Exception:
        pass
    if not results:
        try:
            for r in nominatim("search", {"q": q, "format": "jsonv2", "limit": 8, "addressdetails": 1, "accept-language": "en"}):
                a = r.get("address", {})
                name = r.get("name") or r.get("display_name", "").split(",")[0]
                town = a.get("city") or a.get("town") or a.get("village")
                detail = join_unique([x for x in (town, a.get("county"), a.get("state"), a.get("country")) if x != name])
                results.append(place(name, a.get("state"), a.get("country"), float(r["lat"]), float(r["lon"]), detail,
                                     (r.get("addresstype") or r.get("type") or "").replace("_", " ")))
        except Exception:
            pass
    seen, unique = set(), []
    for r in results:  # the same place often appears twice (e.g. a town and its boundary)
        k = (r["name"].lower(), r["detail"].lower())
        if k not in seen:
            seen.add(k)
            unique.append(r)
    _search_cache[key] = unique[:7]
    return _search_cache[key]


def reverse_place(lat, lon):
    """Nearest town/region/country for a map pin. Unnamed places (open sea) give an empty label."""
    key = (round(lat, 3), round(lon, 3))
    if key in _reverse_cache:
        return _reverse_cache[key]
    result = {"label": "", "country": ""}
    try:
        d = nominatim("reverse", {"lat": lat, "lon": lon, "zoom": 10, "format": "jsonv2",
                                  "addressdetails": 1, "accept-language": "en"})
        if "error" not in d:
            a = d.get("address", {})
            town = (a.get("city") or a.get("town") or a.get("village") or a.get("municipality")
                    or a.get("hamlet") or d.get("name") or a.get("county"))
            result = {"label": join_unique([town, a.get("state"), a.get("country")]), "country": a.get("country", "")}
    except Exception:
        try:
            feats = http_json("https://photon.komoot.io/reverse?" + urlencode({"lat": lat, "lon": lon, "lang": "en"})).get("features", [])
            if feats:
                p = feats[0]["properties"]
                result = {"label": join_unique([p.get("city") or p.get("name"), p.get("state"), p.get("country")]),
                          "country": p.get("country", "")}
        except Exception:
            pass
    _reverse_cache[key] = result
    return result


# ============================================================================
# LIBRARY
# ============================================================================

class Library:
    """library.json: one entry per photo, keyed by content id."""

    def __init__(self):
        self.lock = threading.RLock()
        self.rescan_wanted = False
        self.save_retry = None
        self.data = {"version": 1, "sources": [], "photos": {}}
        if LIBRARY_PATH.exists():
            self.data = json.loads(LIBRARY_PATH.read_text(encoding="utf-8"))
        self.rev = 0              # bumps on every change so the page knows to refresh
        self.undo = []            # [(description, {id: {field: old value}})]
        self.status = {"scanning": False, "scan_done": 0, "scan_total": 0, "scan_note": "",
                       "copies_pending": 0, "copies_done": 0, "copy_errors": [],
                       "publishing": False, "publish_log": "", "publish_ok": None, "publish_url": ""}
        self.pool = ThreadPoolExecutor(max_workers=max(1, min(4, (os.cpu_count() or 2) - 1)))
        self.queued = set()

    @property
    def photos(self):
        return self.data["photos"]

    def changed(self, tags=True):
        """Save library.json (and tags.json) after a change."""
        self.rev += 1
        self.data["updated"] = now_iso()
        self.save()
        if tags:
            self.write_tags()

    def save(self):
        """Write library.json. If the file stays locked, keep the change in memory and retry shortly."""
        with self.lock:
            try:
                atomic_write(LIBRARY_PATH, json.dumps(self.data, indent=1, ensure_ascii=False))
                if self.status.get("save_error"):
                    print("library.json saved.")
                self.status["save_error"] = ""
            except OSError as e:
                self.status["save_error"] = f"Couldn't save library.json yet ({e.strerror or e}); retrying…"
                print(self.status["save_error"])
                if not self.save_retry:
                    def retry():
                        self.save_retry = None
                        self.save()
                    self.save_retry = threading.Timer(3, retry)
                    self.save_retry.daemon = True
                    self.save_retry.start()

    # ---------------------------------------------------------------- scanning
    def add_source(self, folder):
        folder = str(Path(folder).expanduser().resolve())
        if not Path(folder).is_dir():
            raise ValueError(f"not a folder: {folder}")
        with self.lock:
            if folder not in self.data["sources"]:
                self.data["sources"].append(folder)
                self.changed(tags=False)
        self.scan_async()

    def remove_source(self, folder):
        with self.lock:
            self.data["sources"] = [s for s in self.data["sources"] if s != folder]
            self.changed(tags=False)
        self.scan_async()

    def scan_async(self):
        with self.lock:
            if self.status["scanning"]:
                self.rescan_wanted = True  # e.g. a folder was removed mid-scan: scan again when this one ends
                return
            self.status["scanning"] = True
        threading.Thread(target=self._scan, daemon=True).start()

    def _scan(self):
        try:
            self.status.update(scan_done=0, scan_total=0, scan_note="Looking for photos…")
            found = {}
            sources = list(self.data["sources"])
            for src in sources:
                for p in Path(src).rglob("*"):
                    if (p.suffix.lower() in IMAGE_EXTS and p.is_file()
                            and not any(part.startswith(".") for part in p.parts[len(Path(src).parts):])):
                        st = p.stat()
                        found[str(p)] = (st.st_size, st.st_mtime)

            with self.lock:
                by_source = {e["source"]: pid for pid, e in self.photos.items()}
                unchanged = {path for path, (size, mtime) in found.items()
                             if path in by_source
                             and (self.photos[by_source[path]]["file_size"], self.photos[by_source[path]]["file_mtime"]) == (size, mtime)}
            todo = [p for p in found if p not in unchanged]
            self.status.update(scan_total=len(todo), scan_note="Reading new photos…")

            # Hash + read metadata outside the lock (disk work)
            new_info = {}
            for path in todo:
                size, mtime = found[path]
                try:
                    pid = quick_id(path, size)
                    meta = read_metadata(path)
                    new_info[path] = (pid, meta)
                except Exception as e:
                    self.status["copy_errors"].append(f"{Path(path).name}: {e}")
                self.status["scan_done"] += 1

            with self.lock:
                added = moved = edited = dupes = 0
                for path, (pid, meta) in new_info.items():
                    size, mtime = found[path]
                    old_pid = by_source.get(path)
                    if pid in self.photos:
                        e = self.photos[pid]
                        if e["source"] != path and e["source"] in found:
                            dupes += 1  # same photo in two places: keep the first
                            continue
                        moved += e["source"] != path
                        e.update(source=path, file_size=size, file_mtime=mtime, missing=False)
                        continue
                    entry = {"source": path, "file_size": size, "file_mtime": mtime, "missing": False,
                             "added": now_iso(), "location": None, "subjects": [], "galleries": [], **meta}
                    if old_pid and old_pid in self.photos and old_pid != pid:
                        # The file at this path was edited: keep its labels, remake its copies
                        old = self.photos.pop(old_pid)
                        for k in ("location", "subjects", "galleries", "added"):
                            entry[k] = old.get(k, entry[k])
                        if old.get("date_manual") and not entry["taken"]:
                            entry["taken"], entry["date_manual"] = old["taken"], True  # keep a date set by hand
                        delete_copies(old_pid)
                        edited += 1
                    else:
                        added += 1
                    self.photos[pid] = entry

                live = set(found)
                dropped = 0
                for pid, e in list(self.photos.items()):
                    e["missing"] = e["source"] not in live
                    if e["missing"] and not (e.get("location") or e.get("subjects") or e.get("galleries")):
                        # Gone (folder removed, or file deleted) with no labels: nothing worth keeping.
                        # Labeled photos stay, marked missing, so their labels survive a move or re-add.
                        del self.photos[pid]
                        delete_copies(pid)
                        for s in SIZES:  # and any held copies
                            copy_path(pid, s, HELD_DIR).unlink(missing_ok=True)
                        dropped += 1
                self.changed()
                self.status["scan_note"] = (f"{added} new, {moved} moved, {edited} edited"
                                            + (f", {dropped} unlabeled removed" if dropped else "")
                                            + (f", {dupes} duplicates skipped" if dupes else ""))
            self.sync_copies()
        except Exception as e:
            self.status["scan_note"] = f"Scan failed: {e}"
        finally:
            with self.lock:
                again, self.rescan_wanted = self.rescan_wanted, False
                self.status["scanning"] = False
            self.rev += 1
            if again:
                self.scan_async()

    # ---------------------------------------------------------------- web copies
    def sync_copies(self):
        """Make copies for photos in a gallery; delete copies of photos in none (so they aren't published)."""
        with self.lock:
            if self.status["copies_pending"] == 0:
                self.status["copies_done"] = 0  # progress counts restart with each new batch
            moved = False
            for pid, e in self.photos.items():
                if e["galleries"]:
                    if not has_copies(pid) and has_copies(pid, HELD_DIR):
                        move_copies(pid, HELD_DIR, PHOTOS_DIR)  # back in a gallery: publish the kept copies
                        moved = True
                    elif not has_copies(pid) and not e["missing"] and pid not in self.queued:
                        self.queued.add(pid)
                        self.status["copies_pending"] += 1
                        self.pool.submit(self._copy_job, pid, e["source"])
                elif pid not in self.queued:
                    if e["missing"] and has_copies(pid):
                        move_copies(pid, PHOTOS_DIR, HELD_DIR)  # original gone: keep the image, unpublished
                        moved = True
                    else:
                        delete_copies(pid)
            if moved:
                self.write_tags()

    def _copy_job(self, pid, source):
        try:
            make_copies(pid, source)
        except Exception as e:
            self.status["copy_errors"].append(f"{Path(source).name}: {e}")
        finally:
            with self.lock:
                self.queued.discard(pid)
                self.status["copies_pending"] -= 1
                self.status["copies_done"] += 1
                e = self.photos.get(pid)
                if not e or not e["galleries"]:
                    delete_copies(pid)  # removed from galleries while the copy was being made
                if self.status["copies_pending"] == 0:
                    self.write_tags()
                    self.rev += 1  # refresh the page once per batch, not per photo

    # ---------------------------------------------------------------- public tags.json
    def write_tags(self):
        with self.lock:
            out = []
            for pid, e in self.photos.items():
                if not e["galleries"] or not has_copies(pid):
                    continue
                loc = e.get("location")
                out.append({
                    "id": pid,
                    "path": f"photos/{pid}",
                    "width": e["width"], "height": e["height"],
                    "galleries": e["galleries"],
                    "subjects": e["subjects"],
                    "taken": e.get("taken"),
                    "location": {"lat": round(loc["lat"], 4), "lon": round(loc["lon"], 4)} if loc else None,
                    "place": loc.get("label") if loc else None,
                    "country": loc.get("country") if loc else None,
                    "camera": e.get("camera") or {},
                })
            out.sort(key=lambda p: p["taken"] or "", reverse=True)
            data = {"version": 2, "generated": now_iso(), "sizes": SIZES, "photos": out}
            atomic_write(SITE_DIR / "tags.json", json.dumps(data, separators=(",", ":"), ensure_ascii=False))
            headers = ("/*\n  Access-Control-Allow-Origin: *\n"
                       "/photos/*\n  Cache-Control: public, max-age=31536000, immutable\n"
                       "/tags.json\n  Cache-Control: public, max-age=300\n")
            for name, text in (("_headers", headers), ("index.html", PREVIEW_PAGE)):
                target = SITE_DIR / name
                if not target.exists() or target.read_text(encoding="utf-8") != text:
                    atomic_write(target, text)
            return len(out)

    # ---------------------------------------------------------------- edits (all undoable)
    def _remember(self, ids, fields, description):
        snap = {pid: {f: copy.deepcopy(self.photos[pid].get(f)) for f in fields} for pid in ids}
        self.undo.append((description, snap))
        del self.undo[:-100]

    def _ids(self, ids):
        missing = [i for i in ids if i not in self.photos]
        if missing:
            raise ValueError(f"{len(missing)} photo(s) are no longer in the library; refresh the page")
        return list(dict.fromkeys(ids))

    def set_location(self, ids, loc):
        with self.lock:
            ids = self._ids(ids)
            if loc is not None:
                lat, lon = float(loc["lat"]), float(loc["lon"])
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    raise ValueError("coordinates out of range")
                loc = {"lat": lat, "lon": lon, "label": str(loc.get("label") or "")[:200],
                       "country": str(loc.get("country") or "")[:80]}
            self._remember(ids, ["location"], "location")
            for pid in ids:
                self.photos[pid]["location"] = copy.deepcopy(loc)
            self.changed()
            return len(ids)

    def edit_list(self, ids, field, add, remove):
        allowed = {"subjects": SUBJECTS, "galleries": GALLERIES}[field]
        add = [v for v in add if v in allowed]
        remove = [v for v in remove if v in allowed]
        if field == "galleries":  # Featured is always part of All Work
            if "featured" in add and "all" not in add:
                add.append("all")
            if "all" in remove and "featured" not in remove:
                remove.append("featured")
        with self.lock:
            ids = self._ids(ids)
            self._remember(ids, [field], field)
            for pid in ids:
                values = [v for v in self.photos[pid][field] if v not in remove]
                values += [v for v in add if v not in values]
                self.photos[pid][field] = [v for v in allowed if v in values]  # keep a stable order
            self.changed()
        if field == "galleries":
            self.sync_copies()
        return len(ids)

    def set_date(self, ids, date):
        """Give a date to photos the camera didn't date (or change/clear one set here before).
        Camera dates are never touched. date is "YYYY-MM-DD", or None to clear."""
        if date is not None:
            try:
                day = datetime.strptime(date, "%Y-%m-%d")
            except ValueError:
                raise ValueError("date must look like 2024-06-30")
            if not (1900 <= day.year <= datetime.now().year + 1):
                raise ValueError("that date looks wrong")
        with self.lock:
            ids = self._ids(ids)
            todo = [pid for pid in ids if not self.photos[pid].get("taken") or self.photos[pid].get("date_manual")]
            if date is None:
                todo = [pid for pid in todo if self.photos[pid].get("date_manual")]
            self._remember(todo, ["taken", "date_manual"], "date" if date else "clear date")
            for pid in todo:
                e = self.photos[pid]
                if date is None:
                    e["taken"], e["date_manual"] = None, False
                else:
                    e["taken"], e["date_manual"] = f"{date}T12:00:00", True  # noon: no time zone day-slip
            self.changed()
        return len(todo), len(ids) - len(todo)

    def use_camera_gps(self, ids):
        with self.lock:
            ids = self._ids(ids)
            todo = {pid: self.photos[pid]["exif_gps"] for pid in ids if self.photos[pid].get("exif_gps")}
        names = {}
        for lat, lon in todo.values():  # name each distinct spot once (outside the lock: network)
            key = (round(lat, 2), round(lon, 2))
            if key not in names:
                names[key] = reverse_place(lat, lon)
        with self.lock:
            self._remember(list(todo), ["location"], "camera GPS")
            for pid, (lat, lon) in todo.items():
                name = names[(round(lat, 2), round(lon, 2))]
                self.photos[pid]["location"] = {"lat": lat, "lon": lon, "label": name["label"], "country": name["country"]}
            self.changed()
        return len(todo), len(ids) - len(todo)

    def undo_last(self):
        with self.lock:
            if not self.undo:
                raise ValueError("nothing to undo")
            description, snap = self.undo.pop()
            for pid, fields in snap.items():
                if pid in self.photos:
                    self.photos[pid].update(copy.deepcopy(fields))
            self.changed()
        self.sync_copies()
        return description, len(snap)

    # ---------------------------------------------------------------- publish
    def publish_async(self):
        if self.status["publishing"]:
            raise ValueError("already publishing")
        if self.status["copies_pending"]:
            raise ValueError("web copies are still being made; publish when they're done")
        self.status.update(publishing=True, publish_log="Starting…", publish_ok=None)
        threading.Thread(target=self._publish, daemon=True).start()

    def _publish(self):
        try:
            count = self.write_tags()
            npx = shutil.which("npx") or shutil.which("npx.cmd")
            if not npx and Path(r"C:\Program Files\nodejs\npx.cmd").exists():
                npx = r"C:\Program Files\nodejs\npx.cmd"
            if not npx:
                raise RuntimeError("Node.js (npx) not found. Install it from nodejs.org, then restart this app.")
            project = load_config().get("cloudflare_project") or DEFAULT_PROJECT
            cmd = [npx, "--yes", "wrangler", "pages", "deploy", str(SITE_DIR),
                   "--project-name", project, "--branch", "main", "--commit-dirty=true"]
            self.status["publish_log"] = f"Uploading {count} photos to Cloudflare Pages project '{project}'…\n"
            proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=3600)
            log = (proc.stdout or "") + (proc.stderr or "")
            self.status["publish_log"] += log[-6000:]
            self.status["publish_ok"] = proc.returncode == 0
            if proc.returncode == 0:
                self.status["publish_url"] = f"https://{project}.pages.dev"
        except Exception as e:
            self.status["publish_log"] += f"\n{e}"
            self.status["publish_ok"] = False
        finally:
            self.status["publishing"] = False

    # ---------------------------------------------------------------- for the page
    def snapshot(self):
        with self.lock:
            photos = []
            for pid, e in self.photos.items():
                if e["missing"] and not (e["galleries"] and has_copies(pid)):
                    continue  # original gone and not published: hidden (labels kept until the folder is re-added)
                photos.append({
                    "id": pid, "name": Path(e["source"]).name, "folder": str(Path(e["source"]).parent),
                    "taken": e.get("taken") or "", "width": e["width"], "height": e["height"],
                    "location": e.get("location"), "subjects": e["subjects"], "galleries": e["galleries"],
                    "cameraGps": e.get("exif_gps"), "offline": e["missing"], "dateManual": bool(e.get("date_manual")),  # published, original not found
                    "copies": has_copies(pid), "copying": pid in self.queued,
                    "added": e.get("added") or "", "camera": (e.get("camera") or {}).get("camera", ""),
                })
            photos.sort(key=lambda p: (p["taken"], p["name"]))
            return {"rev": self.rev, "sources": self.data["sources"], "photos": photos,
                    "subjects": SUBJECTS, "galleries": GALLERIES, "canUndo": bool(self.undo),
                    "undoLabel": self.undo[-1][0] if self.undo else "",
                    "websiteDir": str(WEBSITE_DIR), "status": self.status,
                    "siteUrl": load_config().get("site_url") or DEFAULT_SITE_URL,
                    "hostUrl": f"https://{load_config().get('cloudflare_project') or DEFAULT_PROJECT}.pages.dev"}


LIB = None


# ============================================================================
# HTTP SERVER (127.0.0.1 only, every request needs this run's random token)
# ============================================================================

def pick_folder_dialog():
    """Native folder picker, run in its own process so it never blocks the server."""
    code = ("import tkinter as tk; from tkinter import filedialog; r = tk.Tk(); r.withdraw(); "
            "r.attributes('-topmost', True); print(filedialog.askdirectory(title='Add a folder of photos') or '')")
    try:
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=600)
        return out.stdout.strip() or None
    except Exception:
        return None


class Handler(BaseHTTPRequestHandler):
    server_version = "PhotoLabeler"

    def log_message(self, fmt, *args):
        pass

    def _host_ok(self):
        return (self.headers.get("Host") or "").split(":")[0] in ("127.0.0.1", "localhost")

    def _send(self, code, body, ctype="application/json", cache=False):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "private, max-age=600" if cache else "no-store")
            self.end_headers()
            self.wfile.write(body)
        except ConnectionError:
            # The browser cancelled the request (e.g. you arrowed past a photo or scrolled
            # away before its image arrived). Normal; nothing to do.
            self.close_connection = True

    def do_GET(self):
        if not self._host_ok():
            return self._send(403, {"error": "forbidden"})
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path == "/":
            html = (HTML_PATH.read_text(encoding="utf-8").replace("__TOKEN__", TOKEN)
                    .replace('"__CARTO_KEY__"', json.dumps(str(load_config().get("carto_key") or ""))))
            return self._send(200, html, "text/html; charset=utf-8")
        if q.get("t") != TOKEN:
            return self._send(403, {"error": "bad token"})
        try:
            if url.path == "/api/library":
                return self._send(200, LIB.snapshot())
            if url.path == "/api/status":
                return self._send(200, {"rev": LIB.rev, "status": LIB.status})
            if url.path == "/api/search":
                bias = (round(float(q["lat"]), 1), round(float(q["lon"]), 1)) if q.get("lat") and q.get("lon") else None
                return self._send(200, {"results": search_places(q.get("q", ""), bias)})
            if url.path == "/api/reverse":
                return self._send(200, reverse_place(float(q["lat"]), float(q["lon"])))
            if url.path in ("/thumb", "/full"):
                pid = q.get("id", "")
                with LIB.lock:
                    e = LIB.photos.get(pid)
                if not e:
                    return self._send(404, {"error": "unknown photo"})
                data, ctype = thumb_bytes(pid, e["source"], 2000 if url.path == "/full" else 400)
                return self._send(200, data, ctype, cache=True)
        except Exception as e:
            return self._send(400, {"error": str(e)})
        return self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self._host_ok() or self.headers.get("X-Token") != TOKEN:
            return self._send(403, {"error": "forbidden"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            b = json.loads(self.rfile.read(length) or b"{}")
            path = urlparse(self.path).path
            if path == "/api/sources/pick":
                folder = pick_folder_dialog()
                if folder:
                    LIB.add_source(folder)
                return self._send(200, {"folder": folder})
            if path == "/api/sources/add":
                LIB.add_source(b["path"].strip().strip('"'))
                return self._send(200, {"ok": True})
            if path == "/api/sources/remove":
                LIB.remove_source(b["path"])
                return self._send(200, {"ok": True})
            if path == "/api/rescan":
                LIB.scan_async()
                return self._send(200, {"ok": True})
            if path == "/api/location":
                n = LIB.set_location(b["ids"], b.get("location"))
                return self._send(200, {"message": f"{'Set' if b.get('location') else 'Cleared'} location on {n} photo{'s' * (n != 1)}"})
            if path == "/api/list":
                n = LIB.edit_list(b["ids"], b["field"], b.get("add", []), b.get("remove", []))
                return self._send(200, {"message": f"Updated {b['field']} on {n} photo{'s' * (n != 1)}"})
            if path == "/api/date":
                done, skipped = LIB.set_date(b["ids"], b.get("date") or None)
                verb = "Dated" if b.get("date") else "Cleared the date on"
                msg = f"{verb} {done} photo{'s' * (done != 1)}"
                if skipped:
                    msg += f" ({skipped} already had a camera date)" if b.get("date") else f" ({skipped} had no date set here)"
                return self._send(200, {"message": msg})
            if path == "/api/camera-gps":
                done, skipped = LIB.use_camera_gps(b["ids"])
                msg = f"Used camera GPS on {done} photo{'s' * (done != 1)}"
                if skipped:
                    msg += f" ({skipped} had none)"
                return self._send(200, {"message": msg})
            if path == "/api/undo":
                what, n = LIB.undo_last()
                return self._send(200, {"message": f"Undid {what} change on {n} photo{'s' * (n != 1)}"})
            if path == "/api/publish":
                LIB.publish_async()
                return self._send(200, {"ok": True})
        except Exception as e:
            return self._send(400, {"error": str(e)})
        return self._send(404, {"error": "not found"})


class QuietServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], ConnectionError):
            return  # browser closed the connection early: not an error worth printing
        super().handle_error(request, client_address)


def main():
    global LIB
    WEBSITE_DIR.mkdir(parents=True, exist_ok=True)
    LIB = Library()
    for arg in sys.argv[1:]:
        LIB.add_source(arg)
    LIB.scan_async()
    LIB.write_tags()

    server = QuietServer(("127.0.0.1", 0), Handler)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print("Photo labeler running at", url)
    print("Website folder:", WEBSITE_DIR)
    print("Press Ctrl+C here to stop.")
    threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        if LIB.status.get("save_error"):
            print("\nSaving library.json before stopping…")
            LIB.save()
            if LIB.status.get("save_error"):
                print("Still couldn't save library.json. Pause Nextcloud sync and start the labeler again;"
                      " your last few changes may need redoing.")
        print("\nStopped.")


if __name__ == "__main__":
    main()
