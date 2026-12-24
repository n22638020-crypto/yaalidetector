from __future__ import annotations

import base64
import html as html_lib
import ipaddress
import json
import logging
import os
import re
import shutil
import socket
import ssl
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("yali.video_ingestion")

YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}

INSTAGRAM_HOSTS = {
    "instagram.com",
    "www.instagram.com",
    "m.instagram.com",
    "instagr.am",
    "www.instagr.am",
}

SOCIAL_VIDEO_PLATFORM_HOSTS: Dict[str, str] = {
    "instagram.com": "Instagram",
    "www.instagram.com": "Instagram",
    "m.instagram.com": "Instagram",
    "instagr.am": "Instagram",
    "www.instagr.am": "Instagram",
    "tiktok.com": "TikTok",
    "www.tiktok.com": "TikTok",
    "m.tiktok.com": "TikTok",
    "vm.tiktok.com": "TikTok",
    "vt.tiktok.com": "TikTok",
    "vimeo.com": "Vimeo",
    "www.vimeo.com": "Vimeo",
    "player.vimeo.com": "Vimeo",
    "facebook.com": "Facebook",
    "www.facebook.com": "Facebook",
    "m.facebook.com": "Facebook",
    "web.facebook.com": "Facebook",
    "fb.watch": "Facebook",
    "www.fb.watch": "Facebook",
    "fb.com": "Facebook",
    "www.fb.com": "Facebook",
    "ig.me": "Instagram",
    "x.com": "X (Twitter)",
    "www.x.com": "X (Twitter)",
    "twitter.com": "X (Twitter)",
    "www.twitter.com": "X (Twitter)",
    "mobile.twitter.com": "X (Twitter)",
    "t.co": "X (Twitter)",
    "video.twimg.com": "X (Twitter)",
    "threads.net": "Threads",
    "www.threads.net": "Threads",
    "reddit.com": "Reddit",
    "www.reddit.com": "Reddit",
    "old.reddit.com": "Reddit",
    "v.redd.it": "Reddit",
    "dailymotion.com": "Dailymotion",
    "www.dailymotion.com": "Dailymotion",
    "dai.ly": "Dailymotion",
    "snapchat.com": "Snapchat",
    "www.snapchat.com": "Snapchat",
    "t.snapchat.com": "Snapchat",
    "story.snapchat.com": "Snapchat",
    "pinterest.com": "Pinterest",
    "www.pinterest.com": "Pinterest",
    "pin.it": "Pinterest",
    "linkedin.com": "LinkedIn",
    "www.linkedin.com": "LinkedIn",
    "lnkd.in": "LinkedIn",
    "twitch.tv": "Twitch",
    "www.twitch.tv": "Twitch",
    "m.twitch.tv": "Twitch",
    "clips.twitch.tv": "Twitch",
    "streamable.com": "Streamable",
    "www.streamable.com": "Streamable",
    "rumble.com": "Rumble",
    "www.rumble.com": "Rumble",
    "bitchute.com": "BitChute",
    "www.bitchute.com": "BitChute",
    "odysee.com": "Odysee",
    "www.odysee.com": "Odysee",
    "bilibili.com": "Bilibili",
    "www.bilibili.com": "Bilibili",
    "b23.tv": "Bilibili",
    "loom.com": "Loom",
    "www.loom.com": "Loom",
    "wistia.com": "Wistia",
    "fast.wistia.net": "Wistia",
    "ted.com": "TED",
    "www.ted.com": "TED",
    "t.me": "Telegram",
    "telegram.me": "Telegram",
    "sharechat.com": "ShareChat",
    "www.sharechat.com": "ShareChat",
    "mojapp.in": "Moj",
    "www.mojapp.in": "Moj",
    "josh.in": "Josh",
    "www.josh.in": "Josh",
    "kwai.com": "Kwai",
    "www.kwai.com": "Kwai",
    "bsky.app": "Bluesky",
    "tumblr.com": "Tumblr",
    "www.tumblr.com": "Tumblr",
    "vk.com": "VK",
    "www.vk.com": "VK",
    "ok.ru": "OK.ru",
    "rutube.ru": "Rutube",
    "imdb.com": "IMDb",
    "www.imdb.com": "IMDb",
    "drive.google.com": "Google Drive",
    "dropbox.com": "Dropbox",
    "www.dropbox.com": "Dropbox",
    "dl.dropboxusercontent.com": "Dropbox",
}

_BARE_DOMAIN_RE = re.compile(
    r"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:[/?#].*)?$",
    re.IGNORECASE,
)
_EMBEDDED_HTTP_URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)


def _match_social_platform(hostname: str) -> str:
    lower = (hostname or "").lower().rstrip(".")
    if not lower:
        return ""
    if lower in SOCIAL_VIDEO_PLATFORM_HOSTS:
        return SOCIAL_VIDEO_PLATFORM_HOSTS[lower]
    for domain, label in SOCIAL_VIDEO_PLATFORM_HOSTS.items():
        if lower.endswith(f".{domain}"):
            return label
    return ""


def _is_instagram_host(hostname: str) -> bool:
    lower = (hostname or "").lower().rstrip(".")
    return any(lower == h or lower.endswith(f".{h}") for h in INSTAGRAM_HOSTS)

DIRECT_VIDEO_EXTENSIONS = (
    ".mp4",
    ".mov",
    ".webm",
    ".mkv",
    ".m4v",
    ".avi",
    ".ogv",
    ".3gp",
    ".flv",
    ".ts",
    ".m3u8",
    ".mpd",
)
ADAPTIVE_STREAM_EXTENSIONS = (".m3u8", ".mpd")

VIDEO_ACCESS_UNAVAILABLE_MESSAGE = "Video access unavailable — please upload the video file."


class VideoAccessUnavailableError(RuntimeError):
    """Raised cleanly when an external platform (e.g. Instagram) blocks authorized video access."""

    def __init__(
        self,
        message: str = VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
        *,
        platform: str = "Social Media",
        detail: str = "",
        status_code: int = 422,
    ):
        super().__init__(message)
        self.platform = platform
        self.detail = detail
        self.status_code = status_code
        self.error_code = "VIDEO_ACCESS_UNAVAILABLE"
        self.requires_upload = True


@dataclass
class ExtractedMediaFrame:
    label: str
    mime_type: str
    data_base64: str
    source: str
    timestamp_seconds: Optional[float] = None
    timestamp_label: str = ""

    def to_inline_part(self) -> Dict[str, Any]:
        return {
            "inlineData": {
                "mimeType": self.mime_type,
                "data": self.data_base64,
            }
        }


def _format_timestamp_label(seconds: float, total_duration: float) -> str:
    safe_s = max(0.0, float(seconds))
    mins = int(safe_s // 60)
    rem = safe_s - mins * 60
    if total_duration < 20.0:
        return f"{mins}:{rem:04.1f}"
    return f"{mins}:{int(round(rem)):02d}"


@dataclass
class YouTubeUrlValidation:
    is_valid_url: bool
    is_youtube: bool
    video_id: str = ""
    canonical_url: str = ""
    error_reason: str = ""
    platform: str = ""
    is_social_video: bool = False
    is_direct_video_url: bool = False


@dataclass
class VideoIngestionArtifact:
    is_video_submission: bool
    is_youtube: bool
    url_valid: bool
    video_id: str = ""
    canonical_url: str = ""
    accessible: bool = False
    access_status: str = "unknown"
    access_reason: str = ""
    title: str = ""
    channel_name: str = ""
    channel_url: str = ""
    duration_seconds: Optional[int] = None
    duration_label: str = ""
    published_at: str = ""
    description_excerpt: str = ""
    thumbnail_url: str = ""
    provider_name: str = ""
    metadata_sources: List[str] = field(default_factory=list)
    frames: List[ExtractedMediaFrame] = field(default_factory=list)
    audio_base64: str = ""
    audio_mime_type: str = ""
    audio_accessible: bool = False
    native_video_uri_eligible: bool = False
    downloaded_video_base64: str = ""
    downloaded_video_mime_type: str = ""
    ingestion_method: str = "none"
    access_limitations: List[str] = field(default_factory=list)

    def to_metadata_dict(self) -> Dict[str, Any]:
        return {
            "isVideoSubmission": self.is_video_submission,
            "isYouTube": self.is_youtube,
            "urlValid": self.url_valid,
            "videoId": self.video_id,
            "canonicalUrl": self.canonical_url,
            "accessible": self.accessible,
            "accessStatus": self.access_status,
            "accessReason": self.access_reason,
            "title": self.title,
            "channelName": self.channel_name,
            "channelUrl": self.channel_url,
            "durationSeconds": self.duration_seconds,
            "durationLabel": self.duration_label,
            "publishedAt": self.published_at,
            "descriptionExcerpt": self.description_excerpt,
            "thumbnailUrl": self.thumbnail_url if not self.thumbnail_url.startswith("data:") else "",
            "providerName": self.provider_name,
            "metadataSources": list(self.metadata_sources),
            "framesExtractedCount": len(self.frames),
            "audioAccessible": self.audio_accessible,
            "nativeVideoUriEligible": self.native_video_uri_eligible,
            "ingestionMethod": self.ingestion_method,
            "accessLimitations": list(self.access_limitations),
        }


def _is_safe_public_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url.strip())
    except Exception:
        return False
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    host = parsed.hostname.lower().strip("[]")
    if host in {"localhost", "0.0.0.0", "::1", "metadata.google.internal"} or host.endswith((".local", ".internal")):
        return False
    try:
        ip = ipaddress.ip_address(host)
        return not (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast)
    except ValueError:
        pass
    try:
        for info in socket.getaddrinfo(host, None):
            addr = info[4][0].split("%")[0]
            ip = ipaddress.ip_address(addr)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
    except Exception:
        # DNS resolution may happen later or fail on network lookup; keep hostname checks intact.
        return True
    return True


def parse_youtube_url(raw_url: str) -> YouTubeUrlValidation:
    cleaned = (raw_url or "").strip()
    if not cleaned:
        return YouTubeUrlValidation(
            is_valid_url=False,
            is_youtube=False,
            error_reason="Empty URL provided.",
        )

    if " " in cleaned and not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", cleaned):
        embedded = _EMBEDDED_HTTP_URL_RE.search(cleaned)
        if embedded:
            cleaned = embedded.group(0).rstrip("),.;!?")

    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", cleaned) and " " not in cleaned:
        host_part = re.split(r"[/?#]", cleaned, maxsplit=1)[0].lower().split(":", 1)[0]
        if (
            host_part in YOUTUBE_HOSTS
            or bool(_match_social_platform(host_part))
            or bool(_BARE_DOMAIN_RE.match(cleaned))
            or any(
                cleaned.split("?", 1)[0].lower().endswith(ext)
                for ext in DIRECT_VIDEO_EXTENSIONS
            )
        ):
            cleaned = f"https://{cleaned}"

    try:
        parsed = urllib.parse.urlparse(cleaned)
    except Exception:
        return YouTubeUrlValidation(
            is_valid_url=False,
            is_youtube=False,
            error_reason="Malformed URL format.",
        )

    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return YouTubeUrlValidation(
            is_valid_url=False,
            is_youtube=False,
            error_reason="URL must start with http:// or https:// and include a valid host.",
        )

    host = (parsed.hostname or "").lower()
    if host not in YOUTUBE_HOSTS:
        platform = _match_social_platform(host)
        path_lower = (parsed.path or "").lower()
        is_direct_video = any(path_lower.endswith(ext) for ext in DIRECT_VIDEO_EXTENSIONS)
        video_id = ""
        path_parts = [p for p in parsed.path.split("/") if p]
        canonical_url = cleaned
        if _is_instagram_host(host):
            lowered = [p.lower() for p in path_parts]
            if len(path_parts) >= 3 and lowered[0] == "share" and lowered[1] in {"reel", "reels", "p", "tv"}:
                video_id = path_parts[2]
            elif len(path_parts) >= 2 and lowered[0] == "share":
                video_id = path_parts[1]
            elif len(path_parts) >= 2 and lowered[0] in {"reel", "reels", "p", "tv"}:
                video_id = path_parts[1]
                segment = "reel" if lowered[0] == "reels" else lowered[0]
                canonical_url = f"https://www.instagram.com/{segment}/{video_id}/"
            elif len(path_parts) >= 3 and lowered[1] in {"reel", "reels", "p", "tv"}:
                video_id = path_parts[2]
                segment = "reel" if lowered[1] == "reels" else lowered[1]
                canonical_url = f"https://www.instagram.com/{segment}/{video_id}/"
        elif path_parts:
            video_id = path_parts[-1]

        return YouTubeUrlValidation(
            is_valid_url=True,
            is_youtube=False,
            video_id=video_id,
            canonical_url=canonical_url,
            platform=platform or ("Direct Video" if is_direct_video else "External Video"),
            is_social_video=bool(platform),
            is_direct_video_url=is_direct_video,
        )

    video_id = ""
    path_parts = [p for p in parsed.path.split("/") if p]

    if host in {"youtu.be", "www.youtu.be"}:
        if path_parts:
            video_id = path_parts[0]
    else:
        if parsed.path == "/watch" or (path_parts and path_parts[0] == "watch"):
            qs = urllib.parse.parse_qs(parsed.query)
            video_id = (qs.get("v") or [""])[0]
        elif len(path_parts) >= 2 and path_parts[0] in {"shorts", "embed", "live", "v", "reels"}:
            video_id = path_parts[1]

    video_id = video_id.strip()
    if not YOUTUBE_ID_RE.match(video_id):
        return YouTubeUrlValidation(
            is_valid_url=False,
            is_youtube=True,
            platform="YouTube",
            error_reason=(
                "YouTube URL is missing a valid 11-character video ID "
                "(expected /watch?v=..., youtu.be/..., or /shorts/...)."
            ),
        )

    return YouTubeUrlValidation(
        is_valid_url=True,
        is_youtube=True,
        video_id=video_id,
        canonical_url=f"https://www.youtube.com/watch?v={video_id}",
        platform="YouTube",
    )


def _format_iso8601_duration(iso_dur: str) -> Tuple[Optional[int], str]:
    match = re.match(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$", (iso_dur or "").strip())
    if not match:
        return None, ""
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    total = hours * 3600 + minutes * 60 + seconds
    if hours > 0:
        return total, f"{hours}:{minutes:02d}:{seconds:02d}"
    return total, f"{minutes}:{seconds:02d}"


def _format_seconds(total_seconds: Optional[int]) -> str:
    if total_seconds is None or total_seconds < 0:
        return ""
    hours = total_seconds // 3600
    minutes = (total_seconds % 3600) // 60
    seconds = total_seconds % 60
    if hours > 0:
        return f"{hours}:{minutes:02d}:{seconds:02d}"
    return f"{minutes}:{seconds:02d}"


def _http_get_json(url: str, timeout: float = 10.0) -> Tuple[int, Optional[Dict[str, Any]], str]:
    if not _is_safe_public_url(url):
        return 403, None, "Blocked unsafe URL."
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "YaliDetectorBot/1.0 (+https://yalidetector.local)",
            "Accept": "application/json",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return int(resp.status), json.loads(raw), ""
    except urllib.error.HTTPError as exc:
        return int(exc.code), None, exc.reason or f"HTTP {exc.code}"
    except Exception as exc:
        return 0, None, str(exc)


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        if not _is_safe_public_url(resolved):
            raise urllib.error.HTTPError(resolved, 403, "Blocked unsafe redirect target.", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _http_get_bytes(url: str, timeout: float = 10.0, max_bytes: int = 20 * 1024 * 1024) -> Tuple[int, bytes, str]:
    if not _is_safe_public_url(url):
        return 403, b"", ""
    ctx = ssl.create_default_context()
    opener = urllib.request.build_opener(
        _SafeRedirectHandler(),
        urllib.request.HTTPSHandler(context=ctx),
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with opener.open(req, timeout=timeout) as resp:
            final_url = resp.geturl()
            if final_url and not _is_safe_public_url(final_url):
                return 403, b"", ""
            ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            data = resp.read(max_bytes + 1)
            if len(data) > max_bytes:
                return 413, b"", ""
            return int(resp.status), data, ctype
    except urllib.error.HTTPError as exc:
        return int(exc.code), b"", ""
    except Exception:
        return 0, b"", ""


def _fetch_youtube_data_api(video_id: str) -> Optional[Dict[str, Any]]:
    api_key = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if not api_key or not video_id:
        return None
    endpoint = (
        "https://www.googleapis.com/youtube/v3/videos"
        f"?part=snippet,contentDetails,status&id={urllib.parse.quote(video_id)}"
        f"&key={urllib.parse.quote(api_key)}"
    )
    status, data, err = _http_get_json(endpoint, timeout=10.0)
    if status != 200 or not isinstance(data, dict):
        logger.info("YouTube Data API v3 unavailable (%s): %s", status, err)
        return None
    items = data.get("items") or []
    if not items:
        return {"_not_found": True}
    return items[0]


def _extract_watch_page_metadata(canonical_url: str) -> Dict[str, Any]:
    """Best-effort inspection of public watch-page JSON when YouTube does not require bot verification."""
    if not _is_safe_public_url(canonical_url):
        return {}
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        canonical_url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8.0, context=ctx) as resp:
            html = resp.read(1_500_000).decode("utf-8", errors="replace")
    except Exception:
        return {}

    match = re.search(r"ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;", html)
    if not match:
        return {}
    try:
        player = json.loads(match.group(1))
    except Exception:
        return {}

    playability = player.get("playabilityStatus") or {}
    video_details = player.get("videoDetails") or {}
    micro = (player.get("microformat") or {}).get("playerMicroformatRenderer") or {}
    length_raw = video_details.get("lengthSeconds")
    duration_seconds = int(length_raw) if str(length_raw or "").isdigit() else None

    return {
        "playability_status": str(playability.get("status") or ""),
        "playability_reason": str(playability.get("reason") or ""),
        "title": str(video_details.get("title") or ""),
        "channel_name": str(video_details.get("author") or ""),
        "duration_seconds": duration_seconds,
        "published_at": str(micro.get("publishDate") or ""),
        "description": str(video_details.get("shortDescription") or ""),
    }


def retrieve_youtube_metadata(validation: YouTubeUrlValidation) -> VideoIngestionArtifact:
    artifact = VideoIngestionArtifact(
        is_video_submission=True,
        is_youtube=True,
        url_valid=validation.is_valid_url,
        video_id=validation.video_id,
        canonical_url=validation.canonical_url,
    )

    if not validation.is_valid_url:
        artifact.accessible = False
        artifact.access_status = "invalid_url"
        artifact.access_reason = validation.error_reason or "Invalid YouTube URL."
        artifact.access_limitations.append(artifact.access_reason)
        return artifact

    # 1. Check YouTube Data API v3 if key is configured
    yt_api_item = _fetch_youtube_data_api(validation.video_id)
    if isinstance(yt_api_item, dict):
        if yt_api_item.get("_not_found"):
            artifact.accessible = False
            artifact.access_status = "unavailable"
            artifact.access_reason = "Video ID was not found via YouTube Data API v3 (may be deleted or invalid)."
            artifact.metadata_sources.append("YouTube Data API v3")
            artifact.access_limitations.append(artifact.access_reason)
            return artifact

        snippet = yt_api_item.get("snippet") or {}
        details = yt_api_item.get("contentDetails") or {}
        status_info = yt_api_item.get("status") or {}
        privacy = str(status_info.get("privacyStatus") or "public")
        dur_secs, dur_label = _format_iso8601_duration(str(details.get("duration") or ""))
        thumbs = snippet.get("thumbnails") or {}
        best_thumb = (
            (thumbs.get("maxres") or {}).get("url")
            or (thumbs.get("high") or {}).get("url")
            or (thumbs.get("medium") or {}).get("url")
            or ""
        )
        artifact.title = str(snippet.get("title") or "").strip()
        artifact.channel_name = str(snippet.get("channelTitle") or "").strip()
        channel_id = str(snippet.get("channelId") or "").strip()
        if channel_id:
            artifact.channel_url = f"https://www.youtube.com/channel/{channel_id}"
        artifact.published_at = str(snippet.get("publishedAt") or "").strip()
        artifact.description_excerpt = str(snippet.get("description") or "").strip()[:500]
        artifact.duration_seconds = dur_secs
        artifact.duration_label = dur_label
        artifact.thumbnail_url = best_thumb
        artifact.provider_name = "YouTube"
        artifact.metadata_sources.append("YouTube Data API v3")
        if privacy == "private":
            artifact.accessible = False
            artifact.access_status = "private"
            artifact.access_reason = "YouTube Data API reports this video is private."
            artifact.access_limitations.append(artifact.access_reason)
            return artifact
        artifact.accessible = True
        artifact.access_status = "public"

    # 2. Verify via official YouTube oEmbed endpoint
    oembed_url = (
        "https://www.youtube.com/oembed"
        f"?url={urllib.parse.quote(validation.canonical_url, safe='')}&format=json"
    )
    o_status, o_data, o_err = _http_get_json(oembed_url, timeout=10.0)
    if o_status == 200 and isinstance(o_data, dict):
        artifact.metadata_sources.append("YouTube oEmbed API")
        artifact.accessible = True
        artifact.access_status = "public"
        artifact.title = artifact.title or str(o_data.get("title") or "").strip()
        artifact.channel_name = artifact.channel_name or str(o_data.get("author_name") or "").strip()
        artifact.channel_url = artifact.channel_url or str(o_data.get("author_url") or "").strip()
        artifact.thumbnail_url = artifact.thumbnail_url or str(o_data.get("thumbnail_url") or "").strip()
        artifact.provider_name = str(o_data.get("provider_name") or "YouTube")
    elif not artifact.accessible:
        artifact.accessible = False
        if o_status == 404:
            artifact.access_status = "not_found"
            artifact.access_reason = "Video does not exist, was deleted, or has an invalid YouTube ID (oEmbed HTTP 404)."
        elif o_status in {401, 403}:
            artifact.access_status = "restricted"
            artifact.access_reason = f"Video access or embedding is restricted/private (oEmbed HTTP {o_status})."
        elif o_status == 0:
            artifact.access_status = "network_error"
            artifact.access_reason = f"Unable to reach YouTube oEmbed API: {o_err}"
        else:
            artifact.access_status = f"http_{o_status}"
            artifact.access_reason = f"YouTube oEmbed API returned HTTP {o_status} ({o_err})."
        artifact.access_limitations.append(artifact.access_reason)
        return artifact

    watch_meta = _extract_watch_page_metadata(validation.canonical_url)
    if watch_meta:
        if watch_meta.get("duration_seconds") and not artifact.duration_seconds:
            artifact.duration_seconds = int(watch_meta["duration_seconds"])
            artifact.duration_label = _format_seconds(artifact.duration_seconds)
        if watch_meta.get("published_at") and not artifact.published_at:
            artifact.published_at = str(watch_meta["published_at"])
        if watch_meta.get("description") and not artifact.description_excerpt:
            artifact.description_excerpt = str(watch_meta["description"])[:500]
        if watch_meta.get("playability_status") == "OK":
            artifact.metadata_sources.append("YouTube Watch Player Metadata")

    if not artifact.thumbnail_url and artifact.video_id:
        artifact.thumbnail_url = f"https://i.ytimg.com/vi/{artifact.video_id}/hqdefault.jpg"

    return artifact


def acquire_youtube_media_evidence(artifact: VideoIngestionArtifact) -> VideoIngestionArtifact:
    """Fetches YouTube preview keyframes (hqdefault + hq1/hq2/hq3) and prepares native YouTube media inspection."""
    if not artifact.accessible or not artifact.video_id:
        artifact.native_video_uri_eligible = False
        artifact.audio_accessible = False
        artifact.ingestion_method = "metadata_only_inaccessible"
        return artifact

    frame_candidates = [
        ("Cover Frame (hqdefault)", f"https://i.ytimg.com/vi/{artifact.video_id}/hqdefault.jpg"),
        ("Sample Frame 1 (hq1)", f"https://i.ytimg.com/vi/{artifact.video_id}/hq1.jpg"),
        ("Sample Frame 2 (hq2)", f"https://i.ytimg.com/vi/{artifact.video_id}/hq2.jpg"),
        ("Sample Frame 3 (hq3)", f"https://i.ytimg.com/vi/{artifact.video_id}/hq3.jpg"),
    ]
    if artifact.thumbnail_url and all(artifact.thumbnail_url != url for _, url in frame_candidates):
        frame_candidates.insert(0, ("Primary Thumbnail", artifact.thumbnail_url))

    seen_hashes = set()
    for label, img_url in frame_candidates:
        status, raw_bytes, ctype = _http_get_bytes(img_url, timeout=8.0, max_bytes=4 * 1024 * 1024)
        if status == 200 and raw_bytes and ctype.startswith("image/"):
            digest = hash(raw_bytes[:2048])
            if digest in seen_hashes:
                continue
            seen_hashes.add(digest)
            artifact.frames.append(
                ExtractedMediaFrame(
                    label=label,
                    mime_type=ctype,
                    data_base64=base64.b64encode(raw_bytes).decode("ascii"),
                    source=img_url,
                )
            )
            if len(artifact.frames) >= 4:
                break

    artifact.native_video_uri_eligible = True
    artifact.audio_accessible = True
    if artifact.frames:
        artifact.ingestion_method = "youtube_native_stream_and_keyframes"
    else:
        artifact.ingestion_method = "youtube_native_stream"
        artifact.access_limitations.append(
            "YouTube thumbnail keyframes could not be downloaded separately; relying on direct YouTube stream inspection."
        )

    return artifact


def _extract_frames_and_audio_from_bytes(
    raw_bytes: bytes,
    *,
    file_name: str,
    mime_type: str,
    artifact: VideoIngestionArtifact,
) -> VideoIngestionArtifact:
    """Uses ffprobe/ffmpeg to extract up to 6 evenly-spaced representative frames and mono MP3 audio."""
    ffmpeg_bin = shutil.which("ffmpeg")
    ffprobe_bin = shutil.which("ffprobe")
    suffix = Path(file_name or "video.mp4").suffix or ".mp4"

    if len(raw_bytes) <= 10 * 1024 * 1024:
        artifact.downloaded_video_base64 = base64.b64encode(raw_bytes).decode("ascii")
        artifact.downloaded_video_mime_type = mime_type or "video/mp4"

    if not ffmpeg_bin:
        artifact.ingestion_method = "inline_video_binary"
        artifact.audio_accessible = True
        artifact.access_limitations.append("ffmpeg not installed; passing inline video binary directly to multimodal models.")
        return artifact

    with tempfile.TemporaryDirectory(prefix="yali_vid_") as tmpdir:
        tmp_path = Path(tmpdir)
        video_path = tmp_path / f"input{suffix}"
        video_path.write_bytes(raw_bytes)

        has_video_stream = False
        duration_exact: Optional[float] = None
        if ffprobe_bin:
            try:
                probe = subprocess.run(
                    [
                        ffprobe_bin,
                        "-v",
                        "quiet",
                        "-print_format",
                        "json",
                        "-show_format",
                        "-show_streams",
                        str(video_path),
                    ],
                    capture_output=True,
                    text=True,
                    timeout=12,
                )
                if probe.returncode == 0 and probe.stdout:
                    pdata = json.loads(probe.stdout)
                    dur_raw = (pdata.get("format") or {}).get("duration")
                    if dur_raw:
                        duration_exact = max(0.0, float(dur_raw))
                        artifact.duration_seconds = int(round(duration_exact))
                        artifact.duration_label = _format_seconds(artifact.duration_seconds)
                    streams = pdata.get("streams") or []
                    has_video_stream = any(s.get("codec_type") == "video" for s in streams)
                    artifact.audio_accessible = any(s.get("codec_type") == "audio" for s in streams)
                    artifact.metadata_sources.append("ffprobe Media Container Telemetry")
            except Exception as exc:
                logger.info("ffprobe telemetry skipped: %s", exc)
        else:
            has_video_stream = True
            artifact.audio_accessible = True

        # Extract up to 6 representative keyframes at explicit, known timestamps across the video duration
        if duration_exact is not None and duration_exact > 0.0:
            if duration_exact <= 0.6:
                sample_points = [0.0]
                if duration_exact >= 0.3:
                    sample_points.append(round(duration_exact * 0.6, 3))
            else:
                start_margin = min(0.15, duration_exact * 0.05)
                end_margin = min(0.25, duration_exact * 0.08)
                span_start = start_margin
                span_end = max(span_start, duration_exact - end_margin)
                count = 6
                if span_end <= span_start:
                    sample_points = [round(span_start, 3)]
                else:
                    step = (span_end - span_start) / (count - 1)
                    sample_points = [round(span_start + i * step, 3) for i in range(count)]

            for idx, ts_sec in enumerate(sample_points, start=1):
                out_jpg = tmp_path / f"seek_frame_{idx:02d}.jpg"
                try:
                    subprocess.run(
                        [
                            ffmpeg_bin,
                            "-y",
                            "-ss",
                            f"{ts_sec:.3f}",
                            "-i",
                            str(video_path),
                            "-frames:v",
                            "1",
                            "-vf",
                            "scale=480:-1",
                            "-q:v",
                            "5",
                            str(out_jpg),
                        ],
                        capture_output=True,
                        timeout=10,
                    )
                    if out_jpg.exists() and out_jpg.stat().st_size > 0:
                        b64 = base64.b64encode(out_jpg.read_bytes()).decode("ascii")
                        ts_label = _format_timestamp_label(ts_sec, duration_exact)
                        artifact.frames.append(
                            ExtractedMediaFrame(
                                label=f"Keyframe {idx}",
                                mime_type="image/jpeg",
                                data_base64=b64,
                                source=f"ffmpeg://frame_{idx}@{ts_sec:.2f}s",
                                timestamp_seconds=round(ts_sec, 2),
                                timestamp_label=ts_label,
                            )
                        )
                except Exception as exc:
                    logger.info("ffmpeg seek frame %d error: %s", idx, exc)

        # Fallback: sample evenly with fps filter if explicit seeking produced no frames
        if not artifact.frames:
            duration_val = float(duration_exact or artifact.duration_seconds or 12)
            target_fps = min(2.0, max(0.15, 6.0 / max(duration_val, 1.0)))
            try:
                frame_pattern = str(tmp_path / "frame_%02d.jpg")
                subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-i",
                        str(video_path),
                        "-vf",
                        f"fps={target_fps:.3f},scale=480:-1",
                        "-frames:v",
                        "6",
                        "-q:v",
                        "5",
                        frame_pattern,
                    ],
                    capture_output=True,
                    timeout=18,
                )
                extracted_files = sorted(tmp_path.glob("frame_*.jpg"))[:6]
                for idx, jpg in enumerate(extracted_files, start=1):
                    jpg_bytes = jpg.read_bytes()
                    if jpg_bytes:
                        b64 = base64.b64encode(jpg_bytes).decode("ascii")
                        approx_ts = round((idx - 1) / target_fps, 2) if duration_exact else None
                        ts_label = (
                            _format_timestamp_label(approx_ts, duration_exact)
                            if (approx_ts is not None and duration_exact)
                            else ""
                        )
                        artifact.frames.append(
                            ExtractedMediaFrame(
                                label=f"Keyframe {idx}",
                                mime_type="image/jpeg",
                                data_base64=b64,
                                source=f"ffmpeg://frame_{idx}",
                                timestamp_seconds=approx_ts,
                                timestamp_label=ts_label,
                            )
                        )
            except Exception as exc:
                logger.info("ffmpeg frame extraction error: %s", exc)

        # Fallback: extract single frame at t=0 if fps filter yielded 0 frames on ultra-short clips
        if not artifact.frames:
            try:
                single_frame = tmp_path / "frame_fallback.jpg"
                subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-i",
                        str(video_path),
                        "-frames:v",
                        "1",
                        "-vf",
                        "scale=480:-1",
                        "-q:v",
                        "5",
                        str(single_frame),
                    ],
                    capture_output=True,
                    timeout=10,
                )
                if single_frame.exists() and single_frame.stat().st_size > 0:
                    b64 = base64.b64encode(single_frame.read_bytes()).decode("ascii")
                    artifact.frames.append(
                        ExtractedMediaFrame(
                            label="Keyframe 1",
                            mime_type="image/jpeg",
                            data_base64=b64,
                            source="ffmpeg://frame_1",
                            timestamp_seconds=0.0 if duration_exact is not None else None,
                            timestamp_label=_format_timestamp_label(0.0, duration_exact or 0.0)
                            if duration_exact is not None
                            else "",
                        )
                    )
            except Exception as exc:
                logger.info("ffmpeg single frame fallback failed: %s", exc)

        if artifact.frames and not artifact.thumbnail_url:
            artifact.thumbnail_url = f"data:image/jpeg;base64,{artifact.frames[0].data_base64}"

        if artifact.audio_accessible:
            try:
                audio_out = tmp_path / "audio_sample.mp3"
                subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-i",
                        str(video_path),
                        "-vn",
                        "-ac",
                        "1",
                        "-ar",
                        "16000",
                        "-t",
                        "60",
                        "-b:a",
                        "48k",
                        str(audio_out),
                    ],
                    capture_output=True,
                    timeout=18,
                )
                if audio_out.exists() and audio_out.stat().st_size > 0:
                    artifact.audio_base64 = base64.b64encode(audio_out.read_bytes()).decode("ascii")
                    artifact.audio_mime_type = "audio/mp3"
            except Exception as exc:
                logger.info("ffmpeg audio extraction error: %s", exc)

        if not artifact.audio_accessible:
            artifact.access_limitations.append("Video file contains no detectable audio track.")

        if not artifact.frames and not has_video_stream and not artifact.downloaded_video_base64:
            artifact.accessible = False
            artifact.access_status = "corrupt_media"
            artifact.access_reason = "No readable video frames could be decoded from this media stream."
            artifact.access_limitations.append(artifact.access_reason)
            return artifact

        artifact.ingestion_method = (
            "ffmpeg_keyframes_and_audio"
            if artifact.frames or artifact.audio_base64
            else "inline_video_binary"
        )
        return artifact


def _normalize_cloud_video_url(url: str) -> str:
    """Normalizes public Google Drive / Dropbox share links into direct media download URLs."""
    try:
        parsed = urllib.parse.urlparse(url.strip())
    except Exception:
        return url
    host = (parsed.hostname or "").lower()
    if host == "drive.google.com":
        m = re.search(r"/file/d/([A-Za-z0-9_-]{10,})", parsed.path)
        if m:
            file_id = m.group(1)
            return f"https://drive.google.com/uc?export=download&id={urllib.parse.quote(file_id)}"
        qs = urllib.parse.parse_qs(parsed.query)
        if qs.get("id"):
            return f"https://drive.google.com/uc?export=download&id={urllib.parse.quote(qs['id'][0])}"
    if host in {"dropbox.com", "www.dropbox.com"}:
        qs_dict = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
        qs_dict["dl"] = ["1"]
        new_query = urllib.parse.urlencode(qs_dict, doseq=True)
        return urllib.parse.urlunparse(parsed._replace(query=new_query))
    return url


def _is_adaptive_stream_url(url: str, content_type: str = "") -> bool:
    path_lower = urllib.parse.urlparse(url).path.lower()
    if any(path_lower.endswith(ext) for ext in ADAPTIVE_STREAM_EXTENSIONS):
        return True
    ct = (content_type or "").lower()
    return "mpegurl" in ct or "dash+xml" in ct


def _download_adaptive_stream_to_bytes(
    stream_url: str,
    timeout: int = 25,
    max_bytes: int = 14 * 1024 * 1024,
    referer: str = "",
) -> bytes:
    """Uses ffmpeg to capture a short public HLS/DASH stream segment into MP4 bytes safely."""
    if not _is_safe_public_url(stream_url):
        return b""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return b""
    with tempfile.TemporaryDirectory(prefix="yali_hls_") as tmpdir:
        out_path = Path(tmpdir) / "stream.mp4"
        cmd = [
            ffmpeg_bin,
            "-y",
            "-user_agent",
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
        ]
        if referer and _is_safe_public_url(referer):
            parsed_ref = urllib.parse.urlparse(referer)
            origin = f"{parsed_ref.scheme}://{parsed_ref.netloc}"
            cmd.extend(["-headers", f"Referer: {referer}\r\nOrigin: {origin}\r\n"])
        cmd.extend([
            "-rw_timeout",
            "12000000",
            "-i",
            stream_url,
            "-t",
            "25",
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            "-fs",
            str(max_bytes),
            str(out_path),
        ])
        try:
            proc = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)
            if proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 1024:
                return out_path.read_bytes()
        except Exception as exc:
            logger.info("ffmpeg adaptive stream capture skipped: %s", exc)
    return b""


def _clean_candidate_stream_url(raw_candidate: str, base_url: str = "") -> str:
    candidate = html_lib.unescape(raw_candidate or "").strip()
    # Handle JSON double-escaped and single-escaped slashes/quotes/unicode
    for old, new in (
        ("\\\\/", "/"),
        ("\\/", "/"),
        ("\\\\u0026", "&"),
        ("\\u0026", "&"),
        ("\\\\u0025", "%"),
        ("\\u0025", "%"),
        ("\\\\u003d", "="),
        ("\\u003d", "="),
        ("\\\\u003f", "?"),
        ("\\u003f", "?"),
        ("\\\\u002F", "/"),
        ("\\u002F", "/"),
        ("\\\\u002f", "/"),
        ("\\u002f", "/"),
    ):
        candidate = candidate.replace(old, new)
    candidate = candidate.strip("\"'\\ ")
    if base_url and candidate.startswith("/"):
        candidate = urllib.parse.urljoin(base_url, candidate)
    if not (candidate.startswith("https://") or candidate.startswith("http://")):
        return ""
    lower_path = urllib.parse.urlparse(candidate).path.lower()
    if lower_path.endswith((".html", ".htm", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".css", ".js")):
        return ""
    if "/embed" in lower_path and not any(lower_path.endswith(ext) for ext in DIRECT_VIDEO_EXTENSIONS):
        return ""
    return candidate


def _extract_public_video_stream_urls(page_html: str, base_url: str = "") -> List[str]:
    """Inspects authorized public metadata tags, JSON-LD, escaped player JSON, and HTML5 video tags for real video stream URLs."""
    patterns = [
        r'<meta[^>]+property=["\']og:video:secure_url["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:video:secure_url["\']',
        r'<meta[^>]+property=["\']og:video(?::url)?["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:video(?::url)?["\']',
        r'<meta[^>]+name=["\']twitter:player:stream["\'][^>]+content=["\']([^"\']+)["\']',
        r'<video[^>]+src=["\']([^"\']+)["\']',
        r'<source[^>]+src=["\']([^"\']+)["\']',
    ]
    json_fields = (
        "contentUrl",
        "playable_url_quality_hd",
        "browser_native_hd_url",
        "hd_src",
        "video_url",
        "playback_url",
        "playable_url",
        "browser_native_sd_url",
        "sd_src",
        "fallback_url",
        "mp4Url",
        "hls_url",
    )
    for field in json_fields:
        # Escaped JSON string (e.g. \"video_url\":\"https:\\/\\/...\\u0026...\")
        patterns.append(rf'\\"{field}\\"\s*:\s*\\"(https?:(?:[^"\\]|\\(?!"))+)\\"')
        # Plain JSON (e.g. "video_url":"https:\/\/...\u0026...")
        patterns.append(rf'"{field}"\s*:\s*"(https?:(?:[^"\\]|\\.)+)"')
    # Fallback scan for any direct public video/HLS/DASH URL embedded in page HTML/JS
    patterns.append(
        r'(https?:(?:\\/\\/|//)(?:[^\s"\'<>\\]|\\/|\\u0026)+\.(?:mp4|webm|mov|m4v|m3u8|mpd)(?:\?(?:[^\s"\'<>\\]|\\u0026|\\u003d|\\u0025|\\u002f|\\/)*)?)'
    )
    results: List[str] = []
    seen = set()
    for pat in patterns:
        for match in re.finditer(pat, page_html, re.IGNORECASE):
            cleaned = _clean_candidate_stream_url(match.group(1), base_url=base_url)
            if cleaned and cleaned not in seen:
                seen.add(cleaned)
                results.append(cleaned)
                if len(results) >= 6:
                    return results
    return results


def _extract_public_video_stream_url(page_html: str) -> str:
    """Backward-compatible single best video stream URL extractor."""
    urls = _extract_public_video_stream_urls(page_html)
    return urls[0] if urls else ""


def _resolve_public_url(url: str, timeout: float = 8.0) -> str:
    """Follows SSRF-safe redirects (e.g. instagram.com/share/..., vm.tiktok.com/..., pin.it/...) to canonical URL."""
    if not _is_safe_public_url(url):
        return url
    ctx = ssl.create_default_context()
    opener = urllib.request.build_opener(
        _SafeRedirectHandler(),
        urllib.request.HTTPSHandler(context=ctx),
    )
    req = urllib.request.Request(
        url,
        method="GET",
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,*/*",
            "Range": "bytes=0-1024",
        },
    )
    try:
        with opener.open(req, timeout=timeout) as resp:
            final_url = resp.geturl()
            if final_url and _is_safe_public_url(final_url):
                return final_url
    except Exception:
        return url
    return url


def _fetch_public_oembed(platform: str, url: str) -> Dict[str, Any]:
    """Queries official key-free public oEmbed endpoints for metadata and iframe hints."""
    encoded = urllib.parse.quote(url, safe="")
    endpoints = {
        "TikTok": f"https://www.tiktok.com/oembed?url={encoded}",
        "Vimeo": f"https://vimeo.com/api/oembed.json?url={encoded}",
        "Dailymotion": f"https://www.dailymotion.com/services/oembed?url={encoded}",
        "Reddit": f"https://www.reddit.com/oembed?url={encoded}",
    }
    ep = endpoints.get(platform)
    if not ep:
        return {}
    status, data, _ = _http_get_json(ep, timeout=8.0)
    if status == 200 and isinstance(data, dict):
        return data
    return {}


def _extract_meta_tag(page_html: str, prop: str) -> str:
    for pat in (
        rf'<meta[^>]+property=["\']{re.escape(prop)}["\'][^>]+content=["\']([^"\']+)["\']',
        rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']{re.escape(prop)}["\']',
    ):
        m = re.search(pat, page_html, re.IGNORECASE)
        if m:
            return html_lib.unescape(m.group(1)).strip()
    return ""


def _try_ingest_stream_url(
    stream_url: str,
    *,
    platform: str,
    video_id: str,
    artifact: VideoIngestionArtifact,
    source_label: str,
    referer: str = "",
) -> Optional[VideoIngestionArtifact]:
    if not stream_url or not _is_safe_public_url(stream_url):
        return None
    if _is_adaptive_stream_url(stream_url):
        hls_bytes = _download_adaptive_stream_to_bytes(stream_url, referer=referer)
        if hls_bytes:
            artifact.accessible = True
            artifact.access_status = "adaptive_video_stream"
            artifact.title = artifact.title or f"{platform} Video"
            artifact.metadata_sources.append(f"{source_label} (HLS/DASH)")
            return _extract_frames_and_audio_from_bytes(
                hls_bytes,
                file_name=f"{video_id or 'stream'}.mp4",
                mime_type="video/mp4",
                artifact=artifact,
            )
        return None

    v_status, v_bytes, v_ctype = _http_get_bytes(stream_url, timeout=15.0)
    if v_status == 200 and v_bytes:
        if _is_adaptive_stream_url(stream_url, v_ctype):
            hls_bytes = _download_adaptive_stream_to_bytes(stream_url, referer=referer)
            if hls_bytes:
                artifact.accessible = True
                artifact.access_status = "adaptive_video_stream"
                artifact.title = artifact.title or f"{platform} Video"
                artifact.metadata_sources.append(f"{source_label} (HLS/DASH)")
                return _extract_frames_and_audio_from_bytes(
                    hls_bytes,
                    file_name=f"{video_id or 'stream'}.mp4",
                    mime_type="video/mp4",
                    artifact=artifact,
                )
        if v_ctype.startswith("video/") or v_ctype == "application/octet-stream":
            artifact.accessible = True
            artifact.access_status = "authorized_stream"
            artifact.title = artifact.title or f"{platform} Video"
            artifact.metadata_sources.append(source_label)
            return _extract_frames_and_audio_from_bytes(
                v_bytes,
                file_name=f"{video_id or 'social'}.mp4",
                mime_type=v_ctype if v_ctype.startswith("video/") else "video/mp4",
                artifact=artifact,
            )
    return None


def retrieve_social_video_evidence(validation: YouTubeUrlValidation) -> VideoIngestionArtifact:
    """
    Attempts authorized video retrieval for Instagram, TikTok, Vimeo, X, Facebook, Snapchat,
    LinkedIn, Twitch, Reddit, Streamable, Google Drive, Dropbox, direct MP4/MOV/WEBM, HLS/DASH,
    or any public webpage URL serving a real video/* stream.
    If the platform restricts direct video access (returns no readable video/* stream), raises
    VideoAccessUnavailableError instead of guessing from URL/title/thumbnail.
    """
    platform = validation.platform or "Social Media"
    target_url = _normalize_cloud_video_url(validation.canonical_url)
    artifact = VideoIngestionArtifact(
        is_video_submission=True,
        is_youtube=False,
        url_valid=validation.is_valid_url,
        video_id=validation.video_id,
        canonical_url=validation.canonical_url,
        provider_name=platform,
    )

    if not validation.is_valid_url or not _is_safe_public_url(target_url):
        raise VideoAccessUnavailableError(
            VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
            platform=platform,
            detail=validation.error_reason or "Submitted URL could not be safely validated.",
        )

    # 1. Direct video file / adaptive HLS/DASH stream URL (.mp4, .mov, .webm, .m3u8, .mpd, Drive/Dropbox)
    if validation.is_direct_video_url or target_url != validation.canonical_url:
        ingested = _try_ingest_stream_url(
            target_url,
            platform=platform,
            video_id=validation.video_id,
            artifact=artifact,
            source_label="Direct Video Stream" if validation.is_direct_video_url else f"{platform} Direct Download",
        )
        if ingested is not None:
            return ingested
        if validation.is_direct_video_url:
            raise VideoAccessUnavailableError(
                VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
                platform=platform,
                detail="Direct video stream could not be downloaded or decoded.",
            )

    # 2. Resolve shortened/share URLs safely (instagram.com/share/..., vm.tiktok.com, fb.watch, pin.it, dai.ly, t.co)
    effective_url = target_url
    effective_video_id = validation.video_id
    lower_url = target_url.lower()
    if any(
        token in lower_url
        for token in (
            "/share/",
            "instagr.am/",
            "vm.tiktok.com/",
            "vt.tiktok.com/",
            "fb.watch/",
            "pin.it/",
            "dai.ly/",
            "b23.tv/",
            "lnkd.in/",
            "t.co/",
            "t.snapchat.com/",
        )
    ):
        resolved = _resolve_public_url(target_url)
        if resolved and resolved != target_url:
            effective_url = resolved
            reparsed = parse_youtube_url(resolved)
            if reparsed.is_valid_url:
                if reparsed.video_id:
                    effective_video_id = reparsed.video_id
                if reparsed.platform:
                    platform = reparsed.platform
                    artifact.provider_name = platform
                if reparsed.canonical_url:
                    artifact.canonical_url = reparsed.canonical_url
                    effective_url = reparsed.canonical_url
                if reparsed.is_direct_video_url:
                    ingested = _try_ingest_stream_url(
                        effective_url,
                        platform=platform,
                        video_id=effective_video_id,
                        artifact=artifact,
                        source_label="Resolved Direct Video Stream",
                    )
                    if ingested is not None:
                        return ingested

    # 3. Authorized Meta / Instagram Graph oEmbed check if access token is configured
    meta_token = (
        os.environ.get("INSTAGRAM_ACCESS_TOKEN")
        or os.environ.get("META_ACCESS_TOKEN")
        or ""
    ).strip()
    if platform == "Instagram" and meta_token:
        graph_url = (
            "https://graph.facebook.com/v20.0/instagram_oembed"
            f"?url={urllib.parse.quote(effective_url, safe='')}"
            f"&access_token={urllib.parse.quote(meta_token, safe='')}"
        )
        g_status, g_data, _ = _http_get_json(graph_url, timeout=10.0)
        if g_status == 200 and isinstance(g_data, dict):
            artifact.metadata_sources.append("Meta Instagram oEmbed API")
            artifact.title = str(g_data.get("title") or "").strip()
            artifact.channel_name = str(g_data.get("author_name") or "").strip()

    # 4. Key-free official public oEmbed metadata check (TikTok, Vimeo, Dailymotion, Reddit)
    candidate_pages: List[str] = [effective_url]
    if target_url != effective_url:
        candidate_pages.append(target_url)

    oembed_data = _fetch_public_oembed(platform, effective_url)
    if oembed_data:
        artifact.metadata_sources.append(f"{platform} oEmbed API")
        artifact.title = artifact.title or str(oembed_data.get("title") or "").strip()
        artifact.channel_name = artifact.channel_name or str(oembed_data.get("author_name") or "").strip()
        artifact.thumbnail_url = artifact.thumbnail_url or str(oembed_data.get("thumbnail_url") or "").strip()
        embed_html = str(oembed_data.get("html") or "")
        iframe_match = re.search(r'<iframe[^>]+src=["\']([^"\']+)["\']', embed_html, re.IGNORECASE)
        if iframe_match:
            iframe_src = _clean_candidate_stream_url(iframe_match.group(1), base_url=effective_url)
            if iframe_src and _is_safe_public_url(iframe_src):
                candidate_pages.append(iframe_src)
            else:
                raw_iframe = html_lib.unescape(iframe_match.group(1)).strip()
                if raw_iframe.startswith(("https://", "http://")) and _is_safe_public_url(raw_iframe):
                    candidate_pages.append(raw_iframe)

    # 5. Platform-specific public embed pages (Instagram, Vimeo, Dailymotion, Streamable, Reddit)
    if platform == "Instagram" and effective_video_id:
        candidate_pages.extend([
            f"https://www.instagram.com/reel/{effective_video_id}/embed/captioned/",
            f"https://www.instagram.com/p/{effective_video_id}/embed/captioned/",
            f"https://www.instagram.com/reel/{effective_video_id}/embed/",
            f"https://www.instagram.com/tv/{effective_video_id}/embed/captioned/",
        ])
    elif platform == "Vimeo" and effective_video_id and effective_video_id.isdigit():
        candidate_pages.append(f"https://player.vimeo.com/video/{effective_video_id}")
    elif platform == "Streamable" and effective_video_id:
        candidate_pages.append(f"https://streamable.com/e/{effective_video_id}")

    seen_pages = set()
    for page_url in candidate_pages:
        if not page_url or page_url in seen_pages or not _is_safe_public_url(page_url):
            continue
        seen_pages.add(page_url)

        status, page_bytes, ctype = _http_get_bytes(
            page_url, timeout=10.0, max_bytes=3 * 1024 * 1024
        )
        if status == 200 and page_bytes and ctype.startswith("video/"):
            artifact.accessible = True
            artifact.access_status = "public_video_stream"
            artifact.title = artifact.title or f"{platform} Video"
            artifact.metadata_sources.append(f"{platform} Media Stream")
            return _extract_frames_and_audio_from_bytes(
                page_bytes,
                file_name=f"{effective_video_id or 'social'}.mp4",
                mime_type=ctype,
                artifact=artifact,
            )

        if status == 200 and page_bytes and ("html" in ctype or "xhtml" in ctype or ctype == ""):
            page_html = page_bytes.decode("utf-8", errors="replace")
            artifact.title = artifact.title or _extract_meta_tag(page_html, "og:title")
            artifact.thumbnail_url = artifact.thumbnail_url or _extract_meta_tag(page_html, "og:image")
            stream_candidates = _extract_public_video_stream_urls(page_html, base_url=page_url)
            for stream_url in stream_candidates:
                ingested = _try_ingest_stream_url(
                    stream_url,
                    platform=platform,
                    video_id=effective_video_id,
                    artifact=artifact,
                    source_label=f"{platform} Public Media Stream",
                    referer=page_url,
                )
                if ingested is not None:
                    return ingested

    # IMPORTANT: Never classify an Instagram or social-media video from its URL, title, or static thumbnail.
    if platform == "Instagram":
        detail = (
            "Instagram requires login and blocks automated access to Reel/post video streams. "
            "Download the Reel to your device and upload the MP4/MOV file for full frame, audio, and lip-sync forensics."
        )
    elif platform in {"Facebook", "Threads", "Snapchat", "LinkedIn"}:
        detail = (
            f"{platform} protects this video behind login or anti-bot restrictions so our server cannot read the video track directly. "
            "Upload the original video file (MP4, MOV, or WEBM) to inspect actual frames and audio."
        )
    elif platform == "Vimeo":
        detail = (
            "This Vimeo video uses protected or restricted streaming (HTTP 403) that blocks automated inspection. "
            "Upload the original video file (MP4, MOV, or WEBM) to inspect actual frames and audio."
        )
    else:
        detail = (
            f"{platform} restricts direct automated access to the underlying video stream. "
            "Upload the original video file (MP4, MOV, or WEBM) to inspect actual frames and audio."
        )
    raise VideoAccessUnavailableError(
        VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
        platform=platform,
        detail=detail,
    )


def acquire_uploaded_video_evidence(
    file_name: str,
    mime_type: str,
    file_data_base64: str,
) -> VideoIngestionArtifact:
    """Uses ffmpeg/ffprobe to extract evenly-spaced representative frames + audio from an uploaded video."""
    artifact = VideoIngestionArtifact(
        is_video_submission=True,
        is_youtube=False,
        url_valid=True,
        title=file_name or "Uploaded Video File",
        provider_name="Direct File Upload",
    )

    if not file_data_base64:
        artifact.accessible = False
        artifact.access_status = "oversized_or_empty"
        artifact.access_reason = (
            "The uploaded video exceeds the inline transfer limit or did not include readable binary media bytes."
        )
        artifact.access_limitations.append(artifact.access_reason)
        artifact.ingestion_method = "metadata_only_unavailable"
        return artifact

    try:
        raw_bytes = base64.b64decode(file_data_base64)
    except Exception:
        artifact.accessible = False
        artifact.access_status = "corrupt_payload"
        artifact.access_reason = "Uploaded video bytes could not be decoded."
        artifact.access_limitations.append(artifact.access_reason)
        return artifact

    artifact.accessible = True
    artifact.access_status = "uploaded"
    artifact.metadata_sources.append("Uploaded Video File")
    return _extract_frames_and_audio_from_bytes(
        raw_bytes,
        file_name=file_name,
        mime_type=mime_type or "video/mp4",
        artifact=artifact,
    )


def is_video_submission(mode: str, url: str, mime_type: str, file_name: str) -> bool:
    clean_mode = (mode or "").strip().lower()
    if clean_mode == "url" and url:
        parsed_meta = parse_youtube_url(url)
        if parsed_meta.is_youtube or parsed_meta.is_social_video or parsed_meta.is_direct_video_url:
            return True
    if clean_mode == "file":
        if (mime_type or "").lower().startswith("video/"):
            return True
        lower_name = (file_name or "").lower()
        if any(lower_name.endswith(ext) for ext in DIRECT_VIDEO_EXTENSIONS):
            return True
    return False
