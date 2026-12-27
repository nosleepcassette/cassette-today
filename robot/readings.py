#!/usr/bin/env python3
# maps · cassette.help · MIT
"""
readings.py: keeps cassette.help's daily readings coming from GitHub Actions.

    write     draw and write any missing day, from two weeks back to a week ahead, into robot/queue/
    post      move whatever is due (Pacific time) from the queue to readings/daily/
    status    print the queue, and send an alarm and exit 1 if it is short or posting has stopped

A day's draw is saved before it is written up and is never drawn twice.
A write-up that fails the checks never reaches the queue.
Only `write` needs Augury, Swiss Ephemeris and GEMINI_API_KEY. `post` runs on plain Python.
"""
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
SITE = HERE.parent
QUEUE = HERE / "queue"
DAILY = SITE / "readings" / "daily"
PT = ZoneInfo("America/Los_Angeles")

SINGLE, THREE, ICHING = KINDS = ("single-card", "three-card", "iching-integration")
SLOT_HOUR = {SINGLE: 7, THREE: 9, ICHING: 12}
DAYS_AHEAD = 7
LOW_WATER = 3
MAX_CATCH_UP = 14
TRIES_PER_DAY = 6
WRITING_MINUTES = 45  # stop here and save, so a slow Gemini never costs the days already written

MODELS = ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-4-helium", "gemini-3.8-flash"]
API = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"

PLANETS = "sun moon mercury venus mars jupiter saturn uranus neptune pluto".split()
SIGNS = "aries taurus gemini cancer leo virgo libra scorpio sagittarius capricorn aquarius pisces".split()
TRIGRAMS = {"111": "Heaven", "000": "Earth", "100": "Thunder", "010": "Water",
            "001": "Mountain", "011": "Wind", "101": "Fire", "110": "Lake"}


def now():
    return dt.datetime.now(PT)


def long_date(day):
    return f"{day:%B} {day.day}, {day.year}".lower()


def is_complete(folder):
    return all((folder / f"{k}.website.md").exists() for k in KINDS)


# ── drawing ──────────────────────────────────────────────────────────────────

def sky_at(moment):
    import swisseph as swe
    moment = moment.astimezone(dt.timezone.utc)
    jd = swe.julday(moment.year, moment.month, moment.day, moment.hour + moment.minute / 60)
    lon, text, retro = {}, {}, {}
    for i, name in enumerate(PLANETS):
        x, _ = swe.calc_ut(jd, i, swe.FLG_MOSEPH | swe.FLG_SPEED)
        lon[name] = x[0]
        text[name] = f"{int(x[0] % 30)}°{int(x[0] % 1 * 60):02d}' {SIGNS[int(x[0] // 30)]}"
        retro[name] = x[3] < 0
    aspects = []
    for i, a in enumerate(PLANETS):
        for b in PLANETS[i + 1:]:
            gap = abs(lon[a] - lon[b])
            gap = min(gap, 360 - gap)
            for name, angle in dict(conjunction=0, sextile=60, square=90, trine=120, opposition=180).items():
                if abs(gap - angle) < 2:
                    aspects.append([a, name, b])
    return {"planets": text, "retrograde": [p for p in PLANETS if retro[p]], "aspects": aspects}


def hexagram(reading):
    """Facts for one cast. Trigrams are worked out from the lines, not taken from Augury's labels."""
    main, other = reading["primary_hexagram"], reading.get("relating_hexagram")
    lines = [[l["polarity"] == "yang", bool(l["changing"])] for l in reading["lines"]]
    before = "".join("1" if yang else "0" for yang, _ in lines)
    after = "".join("1" if yang != moving else "0" for yang, moving in lines)
    if other and other["binary_top_to_bottom"][::-1] != after:
        raise ValueError(f"relating hexagram {other['number']} doesn't match the changing lines")
    tidy = lambda s, n=None: re.sub(r"\s+", " ", s or "").strip()[:n]
    stack = lambda b: f"{TRIGRAMS[b[3:]]} over {TRIGRAMS[b[:3]]}"
    facts = [
        f"Hexagram {main['number']}, {main['name']}. {stack(before)}. Lines from bottom to top: "
        + ", ".join("solid" if yang else "broken" for yang, _ in lines) + ".",
        f"Judgment: \"{tidy(main['judgment']['text'])}\" {tidy(main['judgment'].get('comments'), 700)}",
        f"Image: \"{tidy(main['image']['text'])}\" {tidy(main['image'].get('comments'), 500)}",
    ]
    changing = [i + 1 for i, (_, moving) in enumerate(lines) if moving]
    for l in main["lines"]:
        if l["line_number"] in changing:
            facts.append(f"Changing line {l['line_number']}: \"{tidy(l['text'])}\" {tidy(l['comments'], 450)}")
    if changing:
        facts.append(f"It changes into Hexagram {other['number']}, {other['name']}, {stack(after)}. "
                     f"Judgment: \"{tidy(other['judgment']['text'])}\"\n"
                     "Explain what each changing line says, and end up at the second hexagram."
                     + (" There are several changing lines, so be brief about each." if len(changing) > 2 else ""))
    else:
        facts.append("No lines change, so there's no second hexagram and the situation holds still.")
    show = lambda h, ls: {"number": h["number"], "name": h["name"], "chinese": h["chinese_name"], "lines": ls}
    return {
        "hexagram": show(main, lines),
        "relating": show(other, [[c == "1", False] for c in after]) if changing else None,
        "facts": "\n".join(facts),
    }


def draw(day):
    from augury.engine import draw_reading, reading_to_json
    from augury.systems.iching.engine import cast_consultation, consultation_to_json
    pictures = dict(l.split("|", 1) for l in (HERE / "pictures.txt").read_text().splitlines() if "|" in l)

    def cards(spread, question):
        found = []
        for c in reading_to_json(draw_reading(spread, question))["drawn_cards"]:
            flipped = bool(c["reversed"])
            words = c["card"]["reversed_keywords" if flipped else "upright_keywords"][:6]
            found.append({"name": c["name"], "reversed": flipped, "facts":
                          f"{c['name']} ({'reversed' if flipped else 'upright'}). Picture notes: {pictures[c['name']]}."
                          + (" It came up upside down." if flipped else "")
                          + f" Traditional meaning: {', '.join(words)}."})
        return found

    return {
        "date": day.isoformat(),
        "drawn": now().date().isoformat(),
        SINGLE: cards("single", "What is the energy and focus for today given the current sky?"),
        THREE: cards("three-card", "Past, present, future: what thread runs through today?"),
        ICHING: hexagram(consultation_to_json(cast_consultation(
            query="What deeper pattern connects today's tarot draws and the current sky?"))),
        "sky": {k: sky_at(dt.datetime(day.year, day.month, day.day, h, tzinfo=PT)) for k, h in SLOT_HOUR.items()},
    }


# ── writing ──────────────────────────────────────────────────────────────────

def sky_facts(sky):
    f = [f"{p} {sky['planets'][p]}" + (" (retrograde)" if p in sky["retrograde"] else "") for p in PLANETS[:7]]
    close = ". ".join(" ".join(a) for a in sky["aspects"])
    return f"Sky facts: {'. '.join(f)}. " + (f"Close aspects: {close}." if close else "No close aspects.")


def prompt(d):
    day = dt.date.fromisoformat(d["date"])
    body = {
        SINGLE: d[SINGLE][0]["facts"],
        THREE: "\n".join(f"{when}: {c['facts']}" for when, c in zip(("Past", "Present", "Future"), d[THREE])),
        ICHING: d[ICHING]["facts"],
    }
    today = [f"{day:%A}, {long_date(day)}.".lower()]
    today += [f"READING {i}\n{body[k]}\n{sky_facts(d['sky'][k])}" for i, k in enumerate(KINDS, 1)]
    return (HERE / "brief.txt").read_text().replace("@@DAY@@", "\n\n".join(today))


def ask(model, messages):
    body = dict(model=model, messages=messages, max_tokens=16000, temperature=0.9, top_p=0.95, reasoning_effort="low")
    request = urllib.request.Request(API, json.dumps(body).encode(), {
        "Authorization": "Bearer " + os.environ["GEMINI_API_KEY"], "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=180) as r:
        choice = json.load(r)["choices"][0]
    if choice.get("finish_reason") not in ("stop", None):
        raise ValueError(f"stopped early: {choice['finish_reason']}")
    return choice["message"]["content"].strip()


RANKS = "Ace|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Page|Knight|Queen|King"


def tidy_text(t):
    t = t.replace("’", "'").replace("‘", "'")
    t = re.sub(r"\bI(?= |')(?! Ching)", "i", t)
    t = re.sub(rf"\b({RANKS}) of (swords|cups|wands|pentacles)\b",
               lambda m: m[1].capitalize() + " of " + m[2].capitalize(), t, flags=re.I)
    t = re.sub(r"\b(the )(high priestess|hierophant|hanged man|empress|emperor|magician)\b",
               lambda m: m[1] + m[2].title(), t)
    t = re.sub(r"\bwheel of fortune\b", "Wheel of Fortune", t)
    t = re.sub(r"\ba (?=[aeio]\w)(?!one|once|eu)", "an ", t)
    return re.sub(r"\bhexagram (\d+)", r"Hexagram \1", t)


SHAPE = {SINGLE: (["the card", "the sky", "what it means together"], 250),
         THREE: (["the spread", "the sky", "the thread"], 420),
         ICHING: (["the hexagram", "the sky", "synthesis"], 560)}
STYLE = ["—", ";", "here's the thing", "honestly", "invites you", "asks you to", "reminds us", "the universe",
         "hold space", "sit with", "argument against this", "best argument against", "argument against it", "the odd detail",
         "the odd thing", "rewritten four times", "journey", "yesterday", "last night", "christmas",
         "new year", "solstice", "as a tarot reader", "clients"]
ASPECT_WORDS = {w: name for name, words in {
    "trine": "trine trines trining", "square": "square squares squaring squared",
    "opposition": "opposition opposes opposing opposite", "sextile": "sextile sextiles sextiling",
    "conjunction": "conjunct conjunction conjoins"}.items() for w in words.split()}


SENTENCE_STARTS = "A An And As At But If In It It's Maybe Sometimes That The There This Today What When You Your".split()
MAJOR_WORDS = ("Fool|Magician|High|Empress|Emperor|Hierophant|Lovers|Chariot|Hermit|Hanged|Devil|Tower|Star|Moon|Sun|World|"
               "Wheel|I Ching|Judgment|Image|Ace|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Page|Knight|Queen|King")


def split_readings(text):
    return [p.strip() for p in re.split(r"^\s*===\s*NEXT\s*===\s*$", text, flags=re.M)]


def heading_line(kind, d):
    """The bold line under a reading's first heading."""
    if kind == ICHING:
        h = d[ICHING]["hexagram"]
        return f"**{h['name']} (#{h['number']})**"
    return "**" + " · ".join(c["name"] + (" (reversed)" if c["reversed"] else "") for c in d[kind]) + "**"


def sky_errors(text, sky):
    """Sky claims that the real sky for that hour doesn't back up."""
    errors = []
    real = {(frozenset((a, b)), name) for a, name, b in sky["aspects"]}
    planet = "|".join(PLANETS)
    for s in re.split(r"(?<=[.!?])\s+|\n", text.lower()):
        named = [(m.start(), m[0]) for m in re.finditer(rf"\b({planet})\b", s)]
        for m in re.finditer(rf"\b({'|'.join(ASPECT_WORDS)})\b", s):
            before = [p for i, p in named if i < m.start()]
            after = [p for i, p in named if i > m.start()]
            if before and after and not any((frozenset((p, after[0])), ASPECT_WORDS[m[1]]) in real for p in before):
                errors.append(f"{before[-1]} {m[1]} {after[0]} is not in the sky facts")
        for m in re.finditer(rf"\b({planet})(?: is| sits| at| retrograde| sitting| moving)* (?:in|through|[\d°' ]+) ?"
                             rf"({'|'.join(SIGNS)})\b", s):
            if not sky["planets"][m[1]].endswith(m[2]):
                errors.append(f"{m[1]} is at {sky['planets'][m[1]]}, not in {m[2]}")
        for m in re.finditer(rf"\b({planet}) (?:is )?(?:in )?retrograde", s):
            if m[1] not in sky["retrograde"]:
                errors.append(f"{m[1]} is not retrograde")
        for deg, minute, sign in re.findall(rf"(\d+)°\s*(\d+)'?\s*(?:of |in )?({'|'.join(SIGNS)})\b", s):
            if f"{int(deg)}°{minute}' {sign}" not in sky["planets"].values():
                errors.append(f"nothing is at {deg}°{minute}' {sign}")
    return errors


def check(text, d):
    """Returns (wrong, clumsy). Anything wrong keeps a day out of the queue. Clumsy only earns a rewrite."""
    parts = split_readings(text)
    if len(parts) != len(KINDS):
        return [f"there are {len(parts)} readings, not {len(KINDS)}"], []
    wrong, clumsy = [], []
    for kind, part in zip(KINDS, parts):
        low, (headings, floor) = part.lower(), SHAPE[kind]
        got = [h.strip().lower() for h in re.findall(r"^## (.+)$", part, re.M)]
        words = len(part.split())
        if got != headings:
            wrong.append(f"{kind}: headings are {got}, should be {headings}")
        if words < floor:
            wrong.append(f"{kind}: only {words} words, needs at least {floor}")
        bold = next((l.lower() for l in part.split("\n") if l.startswith("**")), "")
        if not bold:
            wrong.append(f"{kind}: no bold line naming what was drawn")
        if kind == ICHING:
            h = d[ICHING]["hexagram"]
            if str(h["number"]) not in bold or h["name"].lower() not in bold:
                wrong.append(f"{kind}: the bold line should name Hexagram {h['number']}, {h['name']}")
        else:
            for c in d[kind]:
                name = c["name"].lower()
                if name not in bold or (name + " (reversed)" in bold) != c["reversed"]:
                    wrong.append(f"{kind}: {c['name']} should be {'reversed' if c['reversed'] else 'upright'} in the bold line")
        if "close aspects:" in low or "sky facts" in low or part.count("°") > 6:
            wrong.append(f"{kind}: don't list the sky facts, pick one or two and explain them")
        shouted = re.findall(rf"(?:^|[.!?] )({'|'.join(SENTENCE_STARTS)})\b(?! (?:{MAJOR_WORDS})\b)", part, re.M)
        if len(shouted) > 2:
            wrong.append(f"{kind}: sentences start with capitals, write in lowercase except card and hexagram names")
        wrong += [f"{kind}: {e}" for e in sky_errors(part, d["sky"][kind])]
        clumsy += [f"{kind}: don't use \"{w}\"" for w in STYLE if w in low]
    return wrong, clumsy


class OutOfModels(Exception):
    pass


def write_up(d, spent):
    first = [{"role": "user", "content": prompt(d)}]
    messages, best, turn = first, None, 0
    for _ in range(TRIES_PER_DAY):
        models = [m for m in MODELS if m not in spent]
        if not models:
            if best:
                break
            raise OutOfModels
        model = models[turn % len(models)]
        try:
            text = tidy_text(ask(model, messages))
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")
            print(f"  {model}: HTTP {e.code}", flush=True)
            if e.code in (400, 401, 403, 404) or (e.code == 429 and "PerDay" in detail):
                spent.add(model)
            else:
                turn += 1
                time.sleep(20)
            continue
        except (OSError, ValueError, KeyError, AttributeError) as e:
            print(f"  {model}: {type(e).__name__} {e}", flush=True)
            turn += 1
            time.sleep(5)
            continue
        wrong, clumsy = check(text, d)
        print(f"  {model}: {len(text.split())} words, wrong {wrong}, clumsy {clumsy}", flush=True)
        if not wrong and (best is None or len(clumsy) < best[0]):
            best = (len(clumsy), text, model)
        if not wrong and len(clumsy) <= 1:
            break
        turn += 1
        messages = first + [{"role": "assistant", "content": text}, {"role": "user", "content":
                            "Fix these and return all three readings again in full, same format:\n- "
                            + "\n- ".join(wrong + clumsy)}]
    return best and best[1:]


def hexagram_art(d):
    def stack(h):
        rows = [("────── ○ ──────" if yang else "─────×   ×─────") if moving else
                ("───────────────" if yang else "──────   ──────") for yang, moving in h["lines"]]
        return "\n".join(reversed(rows))
    main, other = d[ICHING]["hexagram"], d[ICHING]["relating"]
    art = f"```\nHexagram {main['number']} - {main['name']} {main['chinese']}\n\n{stack(main)}\n```"
    if other:
        art += f"\n\n```\nRelating: Hexagram {other['number']} - {other['name']} {other['chinese']}\n\n{stack(other)}\n```"
    return art


def assemble(d, text):
    art = json.loads((HERE / "art.json").read_text())
    day, drawn = dt.date.fromisoformat(d["date"]), dt.date.fromisoformat(d["drawn"])
    late = "filled in later, " if drawn > day else ""
    foot = f"*{long_date(day)} · {late}drawn {drawn:%B} {drawn.day} with Augury · archived at cassette.help*"
    foot = foot.replace(f"{drawn:%B}", f"{drawn:%B}".lower())
    pages = {}
    for kind, part in zip(KINDS, split_readings(text)):
        lines = re.sub(r"(?<=\w)'(?=\w)", "’", part).split("\n")
        i = next(i for i, l in enumerate(lines) if l.startswith("**"))
        picture = hexagram_art(d) if kind == ICHING else "\n\n".join(
            f"```tarot\n{art[c['name'].lower()]}\n```" for c in d[kind])
        pages[kind] = "\n\n".join(["\n".join(lines[:i]).strip(), heading_line(kind, d), picture,
                                   "\n".join(lines[i + 1:]).strip(), "---", foot]) + "\n"
    return pages


def days_to_write():
    today = now().date()
    days = [today + dt.timedelta(i) for i in range(-MAX_CATCH_UP, DAYS_AHEAD + 1)]
    return [d for d in days if not is_complete(QUEUE / d.isoformat()) and not is_complete(DAILY / d.isoformat())]


def write():
    spent, failed = set(), []
    stop_at = time.monotonic() + WRITING_MINUTES * 60
    for day in days_to_write():
        if time.monotonic() > stop_at:
            print("out of time, the next run picks up from here")
            return
        folder = QUEUE / day.isoformat()
        folder.mkdir(parents=True, exist_ok=True)
        saved = folder / "draw.json"
        if not saved.exists():
            saved.write_text(json.dumps(draw(day), ensure_ascii=False, indent=1) + "\n")
        d = json.loads(saved.read_text())
        print(day, " / ".join(heading_line(k, d) for k in KINDS), flush=True)
        try:
            result = write_up(d, spent)
        except OutOfModels:
            print("every model is out for today, the next run picks up from here")
            return
        if not result:
            failed.append(day)
            continue
        text, model = result
        for kind, page in assemble(d, text).items():
            (folder / f"{kind}.website.md").write_text(page)
        print(f"  queued, written by {model}", flush=True)
    print("couldn't write:", ", ".join(map(str, failed)) if failed else "nothing, all caught up")


# ── posting ──────────────────────────────────────────────────────────────────

def post():
    clock, moved = now(), []
    for folder in sorted(p for p in QUEUE.glob("*-*-*") if is_complete(p)):
        day = dt.date.fromisoformat(folder.name)
        for kind in KINDS:
            due = dt.datetime(day.year, day.month, day.day, SLOT_HOUR[kind], tzinfo=PT)
            target = DAILY / folder.name / f"{kind}.website.md"
            if clock >= due and not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(folder / target.name, target)
                moved.append(f"{day} {kind}")
        if is_complete(DAILY / folder.name):
            shutil.rmtree(folder)
    print("posted:", ", ".join(moved) or "nothing due")
    if moved:
        subprocess.run([sys.executable, str(SITE / "scripts" / "rebuild-index.py")], check=True)


def telegram(message):
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not (token and chat):
        return
    body = json.dumps({"chat_id": chat, "text": message}).encode()
    request = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", body,
                                     {"Content-Type": "application/json"})
    try:
        urllib.request.urlopen(request, timeout=30).close()
    except OSError as e:
        print(f"Telegram message didn't go out: {type(e).__name__}")


def status():
    today = now().date()
    ahead = 0
    while is_complete(QUEUE / (today + dt.timedelta(ahead + 1)).isoformat()):
        ahead += 1
    problems = []
    if ahead < LOW_WATER:
        problems.append(f"only {ahead} day{'' if ahead == 1 else 's'} of readings left in the queue")
    # The page reads due pieces straight from the queue, so a late post only matters once it's a day old.
    yesterday = (today - dt.timedelta(1)).isoformat()
    with urllib.request.urlopen(f"https://cassette.help/readings/index.json?{int(time.time())}", timeout=60) as r:
        if yesterday not in json.load(r)["dates"]:
            problems.append("yesterday's reading was never posted")
    print(f"{ahead} days queued after today")
    if problems:
        message = "cassette.help: " + " and ".join(problems) + "."
        print(message)
        telegram(message)
        sys.exit(1)


if __name__ == "__main__":
    commands = {"write": write, "post": post, "status": status}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    commands[sys.argv[1]]()
