#!/usr/bin/env python3
# maps · cassette.help · MIT
"""
rebuild-index.py — Rebuild readings/index.json and feed.xml from actual files.

Scans readings/daily/{date}/*.website.md and reconstructs the manifest.
Safe to run any time — does not touch git, does not post anything.

Usage:
    python3 scripts/rebuild-index.py
    python3 scripts/rebuild-index.py --dry-run
"""

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape

SITE_ROOT = Path(__file__).parent.parent
READINGS_DAILY = SITE_ROOT / "readings" / "daily"
INDEX_PATH = SITE_ROOT / "readings" / "index.json"
FEED_PATH = SITE_ROOT / "feed.xml"
SITE_URL = "https://cassette.help"


def extract_card_name(md_text: str, reading_type: str) -> str:
    # Ignore art before scanning for names, and keep sky positions out of spreads.
    text = re.sub(r"(?ms)^```.*?^```[ \t]*$", "", md_text)
    text = re.split(r"(?im)^##\s+the sky\s*$",text)[0]
    if reading_type == "iching-integration":
        m = re.search(r"(?im)^(?:##\s+)?hexagram\s+\d+\s*[:-]\s*(.+)", text)
        if m:
            return m.group(1).strip()
    bold = re.findall(r"\*\*([^*\n]+)\*\*",text)
    if reading_type == "three-card":
        parts = [x.strip() for item in bold for x in item.split("·") if x.strip()]
        return " · ".join(parts[:3])
    return bold[0].strip() if bold else ""


def extract_tags(date_entries: dict) -> list:
    """Extract individual searchable card/hexagram names from a date's readings."""
    tags = []

    single = date_entries.get("single-card", "")
    if single:
        tags.append(single.strip())

    three = date_entries.get("three-card", "")
    if three:
        # Format: "past: Nine of Cups (reversed) · present: Eight of Pentacles · future: King of Swords"
        # Strip position prefixes; keep card name including reversal
        for part in three.split("·"):
            part = part.strip()
            # Remove "past:", "present:", "future:" prefixes (case-insensitive)
            clean = re.sub(r"^(past|present|future)\s*:\s*", "", part, flags=re.I).strip()
            if clean:
                tags.append(clean)

    iching = date_entries.get("iching-integration", "")
    if iching:
        # Strip hanzi: "Innermost Sincerity (中孚)" → "Innermost Sincerity"
        clean = re.sub(r"\s*[\u4e00-\u9fff（）()]+\s*$", "", iching).strip()
        if clean:
            tags.append(clean)

    # Dedup while preserving order
    seen = set()
    result = []
    for t in tags:
        if t.lower() not in seen:
            seen.add(t.lower())
            result.append(t)
    return result


def rebuild_manifest() -> dict:
    # Retain curated titles and tags for the historical archive.
    previous = json.loads(INDEX_PATH.read_text())["dates"] if INDEX_PATH.exists() else {}
    dates: dict = {k:v for k,v in previous.items() if not any(v.values())}
    reading_types = ["single-card", "three-card", "iching-integration"]

    if not READINGS_DAILY.exists():
        print(f"ERROR: {READINGS_DAILY} not found", file=sys.stderr)
        sys.exit(1)

    for date_dir in sorted(READINGS_DAILY.iterdir(), reverse=True):
        if not date_dir.is_dir():
            continue
        date_str = date_dir.name
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            continue
        fields = previous.get(date_str, {})
        explicit = date_dir / "edition.json"
        if explicit.exists():
            fields = json.loads(explicit.read_text())
        for rtype in reading_types:
            f = date_dir / f"{rtype}.website.md"
            if not f.exists():
                continue
            name = fields.get(rtype, "")
            if not name or (rtype == "three-card" and (name.count("·") > 2 or "\n" in name)):
                name = extract_card_name(f.read_text(), rtype) or name
            if date_str not in dates:
                dates[date_str] = {}
            dates[date_str][rtype] = name
        if date_str in dates:
            row = dates[date_str]
            if fields.get("edition"):
                row["edition"] = fields["edition"]
                row["drawn"] = fields["drawn"]
            if fields.get("unavailable"):
                row["unavailable"] = dict(fields["unavailable"])
            for rtype in reading_types:
                if rtype not in row and fields.get(rtype):
                    row.setdefault("unavailable", {})[rtype] = fields[rtype]
                if rtype in row and "unavailable" in row:
                    row["unavailable"].pop(rtype, None)
            tags = fields.get("tags", [])
            if tags or not fields or fields.get("edition") or date_str.startswith("2026-12-"):
                row["tags"] = list(dict.fromkeys(tags + extract_tags(row)))

    return {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "dates": dates,
    }


def rebuild_feed(manifest: dict) -> str:
    dates_sorted = sorted(manifest["dates"].keys(), reverse=True)[:20]

    first_updated = manifest["updated"]
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<feed xmlns="http://www.w3.org/2005/Atom">',
        f'  <title>NO SLEEP CASSETTE — daily oracle</title>',
        f'  <link href="{SITE_URL}/"/>',
        f'  <link rel="self" type="application/atom+xml" href="{SITE_URL}/feed.xml"/>',
        f'  <id>{SITE_URL}/</id>',
        f'  <updated>{first_updated}</updated>',
        f'  <author><name>maps</name><email>bitch@cassette.help</email></author>',
        f'  <subtitle>daily tarot · I Ching · astrology by maps</subtitle>',
    ]
    for date_str in dates_sorted:
        d = manifest["dates"][date_str]
        parts = [d[key] for key in ("single-card","three-card","iching-integration") if d.get(key)]
        updated = d.get("drawn", date_str + "T12:00:00Z")
        title = date_str + (" — " + " · ".join(parts) if parts else "")
        summary = " / ".join(parts) if parts else "readings for " + date_str
        lines += [
            "  <entry>",
            f"    <id>{SITE_URL}/?date={date_str}</id>",
            f"    <title>{escape(title)}</title>",
            f'    <link href="{SITE_URL}/?date={date_str}"/>',
            f"    <updated>{updated}</updated>",
            f"    <summary>{escape(summary)}</summary>",
            "  </entry>",
        ]
    lines.append("</feed>")
    return "\n".join(lines) + "\n"


def main():
    dry_run = "--dry-run" in sys.argv

    manifest = rebuild_manifest()
    feed = rebuild_feed(manifest)

    dates = manifest["dates"]
    print(f"Found {len(dates)} date(s): {', '.join(sorted(dates.keys(), reverse=True)[:5])}")
    for date_str, entries in sorted(dates.items(), reverse=True)[:3]:
        print(f"  {date_str}:")
        for k, v in sorted(entries.items()):
            print(f"    {k}: {v}")

    if dry_run:
        print("\n[DRY RUN] Would write:")
        print(f"  {INDEX_PATH}")
        print(f"  {FEED_PATH}")
        return

    INDEX_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    FEED_PATH.write_text(feed)
    from datetime import date, timedelta
    latest = max(dates)
    streak = 1
    while (date.fromisoformat(latest)-timedelta(days=streak)).isoformat() in dates:
        streak += 1
    (INDEX_PATH.parent / 'streak.json').write_text(json.dumps(dict(streak=streak,last_date=latest))+"\n")
    print(f"\nWrote {INDEX_PATH}")
    print(f"Wrote {FEED_PATH}")


if __name__ == "__main__":
    main()
