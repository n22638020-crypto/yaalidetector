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
    "fb.watch": "Facebook",
    "www.fb.watch": "Facebook",
    "x.com": "X (Twitter)",
    "www.x.com": "X (Twitter)",
    "twitter.com": "X (Twitter)",
    "www.twitter.com": "X (Twitter)",
    "mobile.twitter.com": "X (Twitter)",
    "threads.net": "Threads",
    "www.threads.net": "Threads",
    "reddit.com": "Reddit",
    "www.reddit.com": "Reddit",
    "v.redd.it": "Reddit",
    "dailymotion.com": "Dailymotion",
    "www.dailymotion.com": "Dailymotion",
    "dai.ly": "Dailymotion",
}

DIRECT_VIDEO_EXTENSIONS = (".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi")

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

    def to_inline_part(self) -> Dict[str, Any]:
        return {
            "inlineData": {
                "mimeType": self.mime_type,
                "data": self.data_base64,
            }
        }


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
        platform = SOCIAL_VIDEO_PLATFORM_HOSTS.get(host, "")
        path_lower = (parsed.path or "").lower()
        is_direct_video = any(path_lower.endswith(ext) for ext in DIRECT_VIDEO_EXTENSIONS)
        video_id = ""
        path_parts = [p for p in parsed.path.split("/") if p]
        if host in INSTAGRAM_HOSTS:
            if len(path_parts) >= 2 and path_parts[0].lower() in {"reel", "reels", "p", "tv"}:
                video_id = path_parts[1]
            elif len(path_parts) >= 3 and path_parts[1].lower() in {"reel", "reels", "p", "tv"}:
                video_id = path_parts[2]
        elif path_parts:
            video_id = path_parts[-1]

        return YouTubeUrlValidation(
            is_valid_url=True,
            is_youtube=False,
            video_id=video_id,
            canonical_url=cleaned,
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


def _http_get_bytes(url: str, timeout: float = 10.0, max_bytes: int = 20 * 1024 * 1024) -> Tuple[int, bytes, str]:
    if not _is_safe_public_url(url):
        return 403, b"", ""
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
            "Accept": "*/*",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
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
                        artifact.duration_seconds = int(round(float(dur_raw)))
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

        # Sample up to 6 representative keyframes evenly spaced across the video duration
        duration_val = float(artifact.duration_seconds or 12)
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
                    f"fps={target_fps:.3f},scale=640:-1",
                    "-frames:v",
                    "6",
                    "-q:v",
                    "4",
                    frame_pattern,
                ],
                capture_output=True,
                timeout=18,
            )
            for idx, jpg in enumerate(sorted(tmp_path.glob("frame_*.jpg"))[:6], start=1):
                jpg_bytes = jpg.read_bytes()
                if jpg_bytes:
                    b64 = base64.b64encode(jpg_bytes).decode("ascii")
                    artifact.frames.append(
                        ExtractedMediaFrame(
                            label=f"Extracted Keyframe {idx}",
                            mime_type="image/jpeg",
                            data_base64=b64,
                            source=f"ffmpeg://frame_{idx}",
                        )
                    )
            if artifact.frames and not artifact.thumbnail_url:
                artifact.thumbnail_url = f"data:image/jpeg;base64,{artifact.frames[0].data_base64}"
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
                        "scale=640:-1",
                        "-q:v",
                        "4",
                        str(single_frame),
                    ],
                    capture_output=True,
                    timeout=10,
                )
                if single_frame.exists() and single_frame.stat().st_size > 0:
                    b64 = base64.b64encode(single_frame.read_bytes()).decode("ascii")
                    artifact.frames.append(
                        ExtractedMediaFrame(
                            label="Extracted Keyframe 1",
                            mime_type="image/jpeg",
                            data_base64=b64,
                            source="ffmpeg://frame_1",
                        )
                    )
                    if not artifact.thumbnail_url:
                        artifact.thumbnail_url = f"data:image/jpeg;base64,{b64}"
            except Exception as exc:
                logger.info("ffmpeg single frame fallback failed: %s", exc)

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


def _extract_public_video_stream_url(page_html: str) -> str:
    """Inspects authorized public metadata tags (og:video / twitter:player:stream / contentUrl) for direct video files."""
    patterns = [
        r'<meta[^>]+property=["\']og:video:secure_url["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:video:secure_url["\']',
        r'<meta[^>]+property=["\']og:video(?::url)?["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:video(?::url)?["\']',
        r'<meta[^>]+name=["\']twitter:player:stream["\'][^>]+content=["\']([^"\']+)["\']',
        r'"contentUrl"\s*:\s*"(https:[^"]+)"',
        r'"video_url"\s*:\s*"(https:[^"]+)"',
    ]
    for pat in patterns:
        match = re.search(pat, page_html, re.IGNORECASE)
        if not match:
            continue
        candidate = html_lib.unescape(match.group(1)).replace("\\u0026", "&").replace("\\/", "/").strip()
        if candidate.startswith("https://") or candidate.startswith("http://"):
            lower = candidate.lower()
            # Only treat actual media streams as video candidates (never embed HTML pages)
            if ".html" in lower or "/embed" in lower:
                continue
            return candidate
    return ""


def _extract_meta_tag(page_html: str, prop: str) -> str:
    for pat in (
        rf'<meta[^>]+property=["\']{re.escape(prop)}["\'][^>]+content=["\']([^"\']+)["\']',
        rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']{re.escape(prop)}["\']',
    ):
        m = re.search(pat, page_html, re.IGNORECASE)
        if m:
            return html_lib.unescape(m.group(1)).strip()
    return ""


def retrieve_social_video_evidence(validation: YouTubeUrlValidation) -> VideoIngestionArtifact:
    """
    Attempts authorized video retrieval for Instagram, TikTok, Vimeo, X, Facebook, or direct video URLs.
    If the platform restricts direct video access (returns no readable video/* stream), raises
    VideoAccessUnavailableError instead of guessing from URL/title/thumbnail.
    """
    platform = validation.platform or "Social Media"
    artifact = VideoIngestionArtifact(
        is_video_submission=True,
        is_youtube=False,
        url_valid=validation.is_valid_url,
        video_id=validation.video_id,
        canonical_url=validation.canonical_url,
        provider_name=platform,
    )

    if not validation.is_valid_url or not _is_safe_public_url(validation.canonical_url):
        raise VideoAccessUnavailableError(
            VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
            platform=platform,
            detail=validation.error_reason or "Submitted URL could not be safely validated.",
        )

    # 1. Direct video file URL (.mp4, .mov, .webm, etc.)
    if validation.is_direct_video_url:
        status, raw_bytes, ctype = _http_get_bytes(validation.canonical_url, timeout=15.0)
        if status == 200 and raw_bytes and (ctype.startswith("video/") or ctype == "application/octet-stream"):
            artifact.accessible = True
            artifact.access_status = "direct_video_stream"
            artifact.title = Path(urllib.parse.urlparse(validation.canonical_url).path).name or validation.canonical_url
            artifact.metadata_sources.append("Direct Video Stream")
            return _extract_frames_and_audio_from_bytes(
                raw_bytes,
                file_name=artifact.title,
                mime_type=ctype if ctype.startswith("video/") else "video/mp4",
                artifact=artifact,
            )
        raise VideoAccessUnavailableError(
            VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
            platform=platform,
            detail=f"Direct video stream could not be downloaded (HTTP {status}).",
        )

    # 2. Authorized Meta / Instagram Graph oEmbed check if access token is configured
    meta_token = (
        os.environ.get("INSTAGRAM_ACCESS_TOKEN")
        or os.environ.get("META_ACCESS_TOKEN")
        or ""
    ).strip()
    if platform == "Instagram" and meta_token:
        graph_url = (
            "https://graph.facebook.com/v20.0/instagram_oembed"
            f"?url={urllib.parse.quote(validation.canonical_url, safe='')}"
            f"&access_token={urllib.parse.quote(meta_token, safe='')}"
        )
        g_status, g_data, _ = _http_get_json(graph_url, timeout=10.0)
        if g_status == 200 and isinstance(g_data, dict):
            artifact.metadata_sources.append("Meta Instagram oEmbed API")
            artifact.title = str(g_data.get("title") or "").strip()
            artifact.channel_name = str(g_data.get("author_name") or "").strip()

    # 3. Inspect public response only for a genuine downloadable video/* media stream
    status, page_bytes, ctype = _http_get_bytes(
        validation.canonical_url, timeout=10.0, max_bytes=2 * 1024 * 1024
    )
    if status == 200 and page_bytes and ctype.startswith("video/"):
        artifact.accessible = True
        artifact.access_status = "public_video_stream"
        artifact.title = artifact.title or f"{platform} Video"
        artifact.metadata_sources.append(f"{platform} Media Stream")
        return _extract_frames_and_audio_from_bytes(
            page_bytes,
            file_name=f"{validation.video_id or 'social'}.mp4",
            mime_type=ctype,
            artifact=artifact,
        )

    if status == 200 and page_bytes and "html" in ctype:
        page_html = page_bytes.decode("utf-8", errors="replace")
        artifact.title = artifact.title or _extract_meta_tag(page_html, "og:title")
        artifact.thumbnail_url = artifact.thumbnail_url or _extract_meta_tag(page_html, "og:image")
        stream_url = _extract_public_video_stream_url(page_html)
        if stream_url and _is_safe_public_url(stream_url):
            v_status, v_bytes, v_ctype = _http_get_bytes(stream_url, timeout=15.0)
            if v_status == 200 and v_bytes and v_ctype.startswith("video/"):
                artifact.accessible = True
                artifact.access_status = "authorized_stream"
                artifact.title = artifact.title or f"{platform} Reel"
                artifact.metadata_sources.append(f"{platform} Public Media Stream")
                return _extract_frames_and_audio_from_bytes(
                    v_bytes,
                    file_name=f"{validation.video_id or 'social'}.mp4",
                    mime_type=v_ctype,
                    artifact=artifact,
                )

    # IMPORTANT: Never classify an Instagram or social-media video from its URL, title, or static thumbnail.
    raise VideoAccessUnavailableError(
        VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
        platform=platform,
        detail=(
            f"{platform} restricts direct automated access to the underlying video stream. "
            "Upload the original video file (MP4, MOV, or WEBM) to inspect actual frames and audio."
        ),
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
