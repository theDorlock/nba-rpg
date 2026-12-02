#!/usr/bin/env python3
"""
NBA-RPG Real NBA Data Pipeline
Combines:
  1. Live 2026-27 ESPN NBA team rosters, jersey numbers & head coaches
  2. Basketball GM (alexnoob) real NBA team metadata, contracts & rookie/prospect ratings
  3. NBA 2K26 (wkoverfield/nba2kapi) granular 35-attribute profiles & badges

Outputs: apps/pwa/src/data/nba-data.json (100% static, $0 runtime API cost)
"""

from __future__ import annotations

import concurrent.futures
import json
import math
import os
import re
import unicodedata
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "apps" / "pwa" / "src" / "data" / "nba-data.json"

ESPN_TEAMS_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams?limit=40"
ESPN_ROSTER_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/{team_id}/roster"
BBGM_ROSTER_URL = "https://raw.githubusercontent.com/alexnoob/BasketBall-GM-Rosters/master/2025-26.NBA.Roster.json"
NBA2K_URL = "https://raw.githubusercontent.com/wkoverfield/nba2kapi/main/data/roster-archive/2K26.json"

# Known NBA head coach personality presets (falls back deterministically for others)
STRICT_COACHES = {
    "tom thibodeau", "ime udoka", "erik spoelstra", "rick carlisle",
    "nick nurse", "chris finch", "mike brown", "quin snyder",
    "billy donovan", "doc rivers", "will hardy", "jason kidd",
}
PLAYERS_COACHES = {
    "steve kerr", "tyronn lue", "jj redick", "joe mazzulla",
    "mark daigneault", "kenny atkinson", "jamahl mosley", "chauncey billups",
    "willie green", "charles lee", "jordi fernandez", "darko rajakovic",
}

# ESPN abbreviation -> Standard NBA abbreviation normalization
ESPN_ABBREV_MAP = {
    "GS": "GSW",
    "NO": "NOP",
    "NY": "NYK",
    "SA": "SAS",
    "UTAH": "UTA",
    "WSH": "WAS",
}

# Conference & Division lookup by standard NBA abbrev
TEAM_META: dict[str, tuple[str, str]] = {
    "BOS": ("East", "Atlantic"), "BKN": ("East", "Atlantic"), "NYK": ("East", "Atlantic"),
    "PHI": ("East", "Atlantic"), "TOR": ("East", "Atlantic"),
    "CHI": ("East", "Central"), "CLE": ("East", "Central"), "DET": ("East", "Central"),
    "IND": ("East", "Central"), "MIL": ("East", "Central"),
    "ATL": ("East", "Southeast"), "CHA": ("East", "Southeast"), "MIA": ("East", "Southeast"),
    "ORL": ("East", "Southeast"), "WAS": ("East", "Southeast"),
    "DEN": ("West", "Northwest"), "MIN": ("West", "Northwest"), "OKC": ("West", "Northwest"),
    "POR": ("West", "Northwest"), "UTA": ("West", "Northwest"),
    "GSW": ("West", "Pacific"), "LAC": ("West", "Pacific"), "LAL": ("West", "Pacific"),
    "PHX": ("West", "Pacific"), "SAC": ("West", "Pacific"),
    "DAL": ("West", "Southwest"), "HOU": ("West", "Southwest"), "MEM": ("West", "Southwest"),
    "NOP": ("West", "Southwest"), "SAS": ("West", "Southwest"),
}


def fetch_json(url: str, timeout: int = 25) -> Any:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "NBA-RPG-DataBuilder/1.0 (+https://github.com)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def normalize_name(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    s = s.lower().strip()
    s = re.sub(r"[.'`-]", " ", s)
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def clamp(v: float, lo: int = 25, hi: int = 99) -> int:
    return max(lo, min(hi, int(round(v))))


def map_pos(raw_pos: str, height_in: int) -> str:
    p = (raw_pos or "").upper().strip()
    if p in ("PG", "SG", "SF", "PF", "C"):
        return p
    if p == "G":
        return "PG" if height_in <= 76 else "SG"
    if p == "F":
        return "SF" if height_in <= 80 else "PF"
    if p in ("GF", "G-F", "F-G"):
        return "SF" if height_in >= 79 else "SG"
    if p in ("FC", "F-C", "C-F"):
        return "C" if height_in >= 83 else "PF"
    if height_in <= 75:
        return "PG"
    if height_in <= 78:
        return "SG"
    if height_in <= 80:
        return "SF"
    if height_in <= 82:
        return "PF"
    return "C"


def bbgm_to_24_stats(r: dict[str, Any], pos: str) -> tuple[dict[str, int], int]:
    """Convert BBGM's 15 ratings (0-100) into NBA-RPG's 24 detailed stats + freeThrow."""
    hgt = r.get("hgt", 50)
    stre = r.get("stre", 50)
    spd = r.get("spd", 55)
    jmp = r.get("jmp", 55)
    endu = r.get("endu", 65)
    ins = r.get("ins", 50)
    dnk = r.get("dnk", 55)
    ft = r.get("ft", 72)
    fg = r.get("fg", 55)
    tp = r.get("tp", 55)
    oiq = r.get("oiq", 55)
    diq = r.get("diq", 55)
    drb = r.get("drb", 55)
    pss = r.get("pss", 50)
    reb = r.get("reb", 50)

    # Scale BBGM's compressed 0-100 scale smoothly toward realistic 35-97 NBA rating spread
    def sc(x: float, boost: float = 12.0, mult: float = 0.88) -> int:
        return clamp(x * mult + boost, 32, 97)

    is_big = pos in ("PF", "C")
    is_guard = pos in ("PG", "SG")

    stats = {
        # Shooting & Finishing (7)
        "layup": sc(dnk * 0.65 + ins * 0.35, 16),
        "dunk": sc(dnk * 0.6 + jmp * 0.25 + hgt * 0.15, 10),
        "floater": sc(ins * 0.55 + fg * 0.45, 14),
        "midRange": sc(fg * 0.8 + oiq * 0.2, 16),
        "postControl": sc(ins * 0.7 + stre * 0.3, 12 if is_big else 6),
        "cornerThree": sc(tp * 0.9 + ft * 0.1, 18 if tp >= 45 else 10),
        "topThree": sc(tp * 0.85 + drb * 0.15, 14 if tp >= 45 else 8),
        # Playmaking & Offense IQ (5)
        "ballHandle": sc(drb * 0.85 + spd * 0.15, 15 if is_guard else 8),
        "passAccuracy": sc(pss * 0.8 + oiq * 0.2, 16),
        "passVision": sc(pss * 0.75 + oiq * 0.25, 13),
        "offensiveIQ": sc(oiq * 0.85 + fg * 0.15, 17),
        "drawFoul": sc(dnk * 0.45 + oiq * 0.35 + stre * 0.2, 13),
        # Defense & Rebounding (6)
        "perimeterDefense": sc(diq * 0.55 + spd * 0.45, 16 if not is_big else 8),
        "interiorDefense": sc(diq * 0.5 + hgt * 0.3 + stre * 0.2, 16 if is_big else 8),
        "steal": sc(diq * 0.55 + spd * 0.35 + drb * 0.1, 13),
        "block": sc(hgt * 0.45 + jmp * 0.3 + diq * 0.25, 12 if is_big else 4),
        "defensiveIQ": sc(diq * 0.85 + endu * 0.15, 17),
        "rebounding": sc(reb * 0.7 + hgt * 0.2 + stre * 0.1, 14),
        # Physical & Durability (6)
        "speed": sc(spd, 18),
        "agility": sc(spd * 0.65 + drb * 0.35, 16),
        "vertical": sc(jmp, 18),
        "strength": sc(stre, 16),
        "stamina": clamp(endu * 0.6 + 44, 65, 97),
        "durability": clamp(68 + (endu - 50) * 0.35, 58, 95),
    }
    free_throw = clamp(ft * 0.75 + 24, 48, 95)
    return stats, free_throw


def nba2k_to_24_stats(a: dict[str, Any], pos: str) -> tuple[dict[str, int], int]:
    """Map NBA 2K26 35-attribute object directly into NBA-RPG's 24 detailed stats + freeThrow."""
    def g(key: str, default: int = 65) -> int:
        v = a.get(key)
        return int(v) if isinstance(v, (int, float)) else default

    tp = g("threePointShot", 68)
    bh = g("ballHandle", 65)
    is_big = pos in ("PF", "C")

    stats = {
        # Shooting & Finishing (7)
        "layup": clamp(g("drivingLayup", 72)),
        "dunk": clamp(g("drivingDunk", 65) * 0.65 + g("standingDunk", 60) * 0.35),
        "floater": clamp(g("closeShot", 72)),
        "midRange": clamp(g("midRangeShot", 70)),
        "postControl": clamp(g("postControl", 58) * 0.5 + g("postHook", 55) * 0.25 + g("postFade", 58) * 0.25),
        "cornerThree": clamp(tp + (2 if tp >= 70 else 0), 25, 99),
        "topThree": clamp(tp - (2 if bh < 68 and tp >= 65 else 0), 25, 99),
        # Playmaking & Offense IQ (5)
        "ballHandle": clamp(bh),
        "passAccuracy": clamp(g("passAccuracy", 68)),
        "passVision": clamp(g("passVision", 65) * 0.6 + g("passIQ", 68) * 0.4),
        "offensiveIQ": clamp(g("shotIQ", 74) * 0.55 + g("offensiveConsistency", 70) * 0.45),
        "drawFoul": clamp(g("drawFoul", 64)),
        # Defense & Rebounding (6)
        "perimeterDefense": clamp(g("perimeterDefense", 68)),
        "interiorDefense": clamp(g("interiorDefense", 62)),
        "steal": clamp(g("steal", 62) * 0.6 + g("passPerception", 66) * 0.4),
        "block": clamp(g("block", 58)),
        "defensiveIQ": clamp(g("helpDefenseIQ", 70) * 0.55 + g("defensiveConsistency", 70) * 0.45),
        "rebounding": clamp(g("defensiveRebound", 65) * 0.65 + g("offensiveRebound", 55) * 0.35),
        # Physical & Durability (6)
        "speed": clamp(g("speed", 72)),
        "agility": clamp(g("agility", 72) * 0.7 + g("speedWithBall", 66 if not is_big else 50) * 0.3),
        "vertical": clamp(g("vertical", 72)),
        "strength": clamp(g("strength", 68)),
        "stamina": clamp(g("stamina", 82), 62, 99),
        "durability": clamp(g("durability", 78), 52, 99),
    }
    free_throw = clamp(g("freeThrow", 75), 42, 97)
    return stats, free_throw


def fallback_rookie_stats(pos: str, age: int) -> tuple[dict[str, int], int]:
    """Sensible 64-71 OVR baseline for 2026 rookies/two-way signings missing from both 2K26 & BBGM."""
    base = {
        "PG": dict(layup=72, dunk=58, floater=70, midRange=70, postControl=46, cornerThree=73, topThree=72,
                   ballHandle=76, passAccuracy=74, passVision=72, offensiveIQ=68, drawFoul=64,
                   perimeterDefense=70, interiorDefense=48, steal=66, block=42, defensiveIQ=66, rebounding=52,
                   speed=79, agility=78, vertical=72, strength=58, stamina=82, durability=80),
        "SG": dict(layup=73, dunk=70, floater=68, midRange=71, postControl=50, cornerThree=75, topThree=73,
                   ballHandle=71, passAccuracy=68, passVision=65, offensiveIQ=68, drawFoul=64,
                   perimeterDefense=71, interiorDefense=54, steal=66, block=48, defensiveIQ=67, rebounding=58,
                   speed=77, agility=76, vertical=75, strength=64, stamina=82, durability=80),
        "SF": dict(layup=73, dunk=73, floater=69, midRange=69, postControl=58, cornerThree=73, topThree=69,
                   ballHandle=66, passAccuracy=66, passVision=63, offensiveIQ=68, drawFoul=63,
                   perimeterDefense=72, interiorDefense=64, steal=65, block=58, defensiveIQ=68, rebounding=66,
                   speed=74, agility=73, vertical=75, strength=70, stamina=82, durability=80),
        "PF": dict(layup=74, dunk=76, floater=72, midRange=66, postControl=67, cornerThree=68, topThree=62,
                   ballHandle=58, passAccuracy=63, passVision=60, offensiveIQ=68, drawFoul=64,
                   perimeterDefense=64, interiorDefense=73, steal=58, block=69, defensiveIQ=69, rebounding=75,
                   speed=69, agility=68, vertical=73, strength=76, stamina=80, durability=79),
        "C":  dict(layup=75, dunk=79, floater=74, midRange=60, postControl=71, cornerThree=56, topThree=50,
                   ballHandle=48, passAccuracy=60, passVision=57, offensiveIQ=68, drawFoul=65,
                   perimeterDefense=54, interiorDefense=78, steal=52, block=76, defensiveIQ=70, rebounding=80,
                   speed=62, agility=61, vertical=70, strength=81, stamina=79, durability=78),
    }[pos]
    adj = 1 if age >= 23 else 0
    return {k: clamp(v + adj) for k, v in base.items()}, 73


def derive_tendencies(stats: dict[str, int], pos: str) -> dict[str, int]:
    """Derive 8 realistic Synergy-style offensive play tendencies summing to 100."""
    is_big = pos in ("PF", "C")
    is_guard = pos in ("PG", "SG")

    raw = {
        "pnrHandler": max(2.0, (stats["ballHandle"] * 0.55 + stats["passVision"] * 0.45 - 52) * (1.35 if is_guard else 0.55)),
        "pnrRoller": max(2.0, (stats["dunk"] * 0.45 + stats["floater"] * 0.3 + stats["strength"] * 0.25 - 48) * (1.45 if is_big else 0.22)),
        "iso": max(2.0, (stats["ballHandle"] * 0.4 + stats["midRange"] * 0.3 + stats["layup"] * 0.3 - 58) * 1.15),
        "spotUp": max(6.0, (stats["cornerThree"] * 0.65 + stats["topThree"] * 0.35 - 42) * (0.95 if not is_big else 0.65)),
        "postUp": max(2.0, (stats["postControl"] * 0.65 + stats["strength"] * 0.35 - 52) * (1.35 if is_big else 0.25)),
        "offScreen": max(2.0, (stats["topThree"] * 0.55 + stats["midRange"] * 0.25 + stats["agility"] * 0.2 - 55) * (1.1 if pos in ("SG", "SF", "PG") else 0.25)),
        "cut": max(4.0, (stats["layup"] * 0.4 + stats["dunk"] * 0.3 + stats["offensiveIQ"] * 0.3 - 45) * 0.75),
        "transition": max(5.0, (stats["speed"] * 0.5 + stats["dunk"] * 0.25 + stats["layup"] * 0.25 - 45) * 0.85),
    }
    total = sum(raw.values()) or 1.0
    norm = {k: max(1, int(round((v / total) * 100))) for k, v in raw.items()}
    diff = 100 - sum(norm.values())
    top_key = max(norm, key=lambda k: norm[k])
    norm[top_key] = max(1, norm[top_key] + diff)
    return norm


def derive_badges(stats: dict[str, int], ovr: int) -> list[str]:
    badges: list[str] = []
    if stats["cornerThree"] >= 82 or stats["topThree"] >= 83:
        badges.append("catchAndShoot")
    if stats["topThree"] >= 86 and stats["midRange"] >= 82:
        badges.append("deadeye")
    if stats["dunk"] >= 84 and stats["vertical"] >= 80:
        badges.append("posterizer")
    if stats["passVision"] >= 82 and stats["passAccuracy"] >= 82:
        badges.append("floorGeneral")
    if stats["perimeterDefense"] >= 83 and stats["steal"] >= 76:
        badges.append("perimeterLockdown")
    if stats["block"] >= 82 and stats["interiorDefense"] >= 82:
        badges.append("rimProtector")
    if stats["postControl"] >= 82 and stats["strength"] >= 80:
        badges.append("postBulldozer")
    if stats["offensiveIQ"] >= 86 and ovr >= 84:
        badges.append("clutchGene")
    if stats["durability"] >= 88 and stats["stamina"] >= 86:
        badges.append("ironMan")
    return badges[:5]


def compute_ovr(stats: dict[str, int], pos: str) -> int:
    """Position-aware OVR rating calibrated to NBA 2K scale (60-98)."""
    w_guard = (
        stats["layup"] * 0.08 + stats["midRange"] * 0.08 + stats["cornerThree"] * 0.07 + stats["topThree"] * 0.09 +
        stats["ballHandle"] * 0.11 + stats["passAccuracy"] * 0.09 + stats["passVision"] * 0.09 +
        stats["offensiveIQ"] * 0.09 + stats["perimeterDefense"] * 0.09 + stats["steal"] * 0.04 +
        stats["defensiveIQ"] * 0.06 + stats["speed"] * 0.06 + stats["agility"] * 0.05
    )
    w_wing = (
        stats["layup"] * 0.09 + stats["dunk"] * 0.06 + stats["midRange"] * 0.07 + stats["cornerThree"] * 0.08 +
        stats["topThree"] * 0.07 + stats["ballHandle"] * 0.07 + stats["passVision"] * 0.05 +
        stats["offensiveIQ"] * 0.09 + stats["perimeterDefense"] * 0.10 + stats["interiorDefense"] * 0.05 +
        stats["defensiveIQ"] * 0.08 + stats["rebounding"] * 0.06 + stats["speed"] * 0.07 + stats["vertical"] * 0.06
    )
    w_big = (
        stats["layup"] * 0.08 + stats["dunk"] * 0.08 + stats["floater"] * 0.08 + stats["postControl"] * 0.08 +
        stats["cornerThree"] * 0.04 + stats["offensiveIQ"] * 0.09 + stats["interiorDefense"] * 0.13 +
        stats["block"] * 0.09 + stats["defensiveIQ"] * 0.09 + stats["rebounding"] * 0.12 +
        stats["strength"] * 0.07 + stats["vertical"] * 0.05
    )
    raw = w_guard if pos in ("PG", "SG") else (w_wing if pos == "SF" else w_big)
    return clamp(raw + 3.5, 58, 98)


def coach_personality(coach_name: str, team_abbrev: str) -> str:
    low = normalize_name(coach_name)
    if low in STRICT_COACHES:
        return "strict"
    if low in PLAYERS_COACHES:
        return "players_coach"
    h = sum(ord(c) for c in team_abbrev) % 3
    return ["balanced", "strict", "players_coach"][h]


def main() -> None:
    print("1/4 Fetching BBGM 2025-26 NBA Roster JSON...")
    bbgm = fetch_json(BBGM_ROSTER_URL)

    print("2/4 Fetching NBA 2K26 Granular Ratings JSON...")
    nba2k_raw = fetch_json(NBA2K_URL)

    # Index 2K26 current players by normalized name
    nba2k_by_name: dict[str, dict[str, Any]] = {}
    for p in nba2k_raw:
        if p.get("teamType") == "curr":
            key = normalize_name(p.get("name", ""))
            if key and (key not in nba2k_by_name or p.get("overall", 0) > nba2k_by_name[key].get("overall", 0)):
                nba2k_by_name[key] = p

    # Index BBGM teams & players (including 2026 draft prospects tid == -2!)
    bbgm_teams_by_abbrev: dict[str, dict[str, Any]] = {}
    for t in bbgm.get("teams", []):
        bbgm_teams_by_abbrev[t["abbrev"].upper()] = t

    bbgm_players_by_name: dict[str, dict[str, Any]] = {}
    for p in bbgm.get("players", []):
        full_name = p.get("name") or f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()
        key = normalize_name(full_name)
        if key:
            bbgm_players_by_name[key] = p

    print("3/4 Fetching Live 2026-27 NBA Teams & Rosters from ESPN...")
    espn_teams_resp = fetch_json(ESPN_TEAMS_URL)
    espn_teams_list = espn_teams_resp["sports"][0]["leagues"][0]["teams"]

    def fetch_team_roster(entry: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        t = entry["team"]
        roster = fetch_json(ESPN_ROSTER_URL.format(team_id=t["id"]))
        return t, roster

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        fetched = list(ex.map(fetch_team_roster, espn_teams_list))

    teams_out: list[dict[str, Any]] = []
    players_out: list[dict[str, Any]] = []
    matched_2k = 0
    matched_bbgm = 0
    fallback_count = 0

    for idx, (espn_t, roster_data) in enumerate(sorted(fetched, key=lambda x: ESPN_ABBREV_MAP.get(x[0]["abbreviation"], x[0]["abbreviation"]))):
        raw_abbrev = espn_t["abbreviation"].upper()
        abbrev = ESPN_ABBREV_MAP.get(raw_abbrev, raw_abbrev)
        if abbrev not in TEAM_META:
            continue

        conf, div = TEAM_META[abbrev]
        bbgm_t = bbgm_teams_by_abbrev.get(abbrev, {})
        colors = bbgm_t.get("colors") or [
            f"#{espn_t.get('color', '1d428a')}",
            f"#{espn_t.get('alternateColor', 'ffffff')}",
            "#ffffff",
        ]
        # Ensure valid #hex colors with good contrast
        primary = colors[0] if colors[0].startswith("#") else f"#{colors[0]}"
        secondary = colors[1] if len(colors) > 1 and colors[1].startswith("#") else "#ffffff"

        coaches = roster_data.get("coach") or []
        if coaches:
            c0 = coaches[0]
            coach_name = f"{c0.get('firstName', '')} {c0.get('lastName', '')}".strip() or f"{espn_t['shortDisplayName']} Coach"
        else:
            coach_name = f"{espn_t['shortDisplayName']} Head Coach"

        teams_out.append({
            "id": abbrev,
            "name": espn_t.get("shortDisplayName") or bbgm_t.get("name", abbrev),
            "city": espn_t.get("location") or bbgm_t.get("region", ""),
            "fullName": espn_t.get("displayName", abbrev),
            "abbrev": abbrev,
            "conference": conf,
            "division": div,
            "primaryColor": primary,
            "secondaryColor": secondary,
            "coach": {
                "name": coach_name,
                "personality": coach_personality(coach_name, abbrev),
            },
        })

        used_jerseys: set[int] = set()
        for ath in roster_data.get("athletes", []):
            full_name = ath.get("fullName") or ath.get("displayName") or ""
            if not full_name:
                continue
            key = normalize_name(full_name)

            # Parse jersey
            raw_j = ath.get("jersey")
            try:
                jersey = int(raw_j)
            except (TypeError, ValueError):
                jersey = 0
                while jersey in used_jerseys:
                    jersey += 1
            used_jerseys.add(jersey)

            height_in = int(round(ath.get("height", 78))) if isinstance(ath.get("height"), (int, float)) else 78
            weight_lbs = int(round(ath.get("weight", 215))) if isinstance(ath.get("weight"), (int, float)) else 215
            age = int(ath.get("age", 24)) if isinstance(ath.get("age"), (int, float)) else 24
            raw_pos = (ath.get("position") or {}).get("abbreviation", "")
            pos = map_pos(raw_pos, height_in)

            p2k = nba2k_by_name.get(key)
            pbbgm = bbgm_players_by_name.get(key)

            if p2k and p2k.get("attributes"):
                stats, ft = nba2k_to_24_stats(p2k["attributes"], pos)
                ovr = clamp(p2k.get("overall", compute_ovr(stats, pos)), 58, 98)
                matched_2k += 1
            elif pbbgm and pbbgm.get("ratings"):
                latest_r = pbbgm["ratings"][-1]
                stats, ft = bbgm_to_24_stats(latest_r, pos)
                ovr = compute_ovr(stats, pos)
                matched_bbgm += 1
            else:
                stats, ft = fallback_rookie_stats(pos, age)
                ovr = compute_ovr(stats, pos)
                fallback_count += 1

            # Contract (in $M, rounded to 2 decimals)
            contract_k = (pbbgm or {}).get("contract", {}).get("amount", 0)
            salary_m = round(contract_k / 1000.0, 2) if contract_k else round(max(1.2, (ovr - 62) * 1.15), 2)
            contract_exp = (pbbgm or {}).get("contract", {}).get("exp", 2028)

            # Short display name for 2D court (e.g. "L. James" or "Curry")
            parts = full_name.split()
            short_name = parts[-1]
            if short_name.lower().rstrip(".") in ("jr", "sr", "ii", "iii", "iv") and len(parts) >= 2:
                short_name = parts[-2]

            tendencies = derive_tendencies(stats, pos)
            badges = derive_badges(stats, ovr)

            players_out.append({
                "id": f"{abbrev.lower()}-{ath.get('id', key.replace(' ', '-'))}",
                "name": full_name,
                "shortName": short_name[:12],
                "teamId": abbrev,
                "pos": pos,
                "jersey": jersey,
                "age": age,
                "heightIn": height_in,
                "weightLbs": weight_lbs,
                "ovr": ovr,
                "freeThrow": ft,
                "salaryM": salary_m,
                "contractExp": contract_exp,
                "stats": stats,
                "tendencies": tendencies,
                "badges": badges,
            })

    # Sort players within each team by OVR desc so starting lineups are clean
    players_out.sort(key=lambda p: (p["teamId"], -p["ovr"]))

    # Also extract top 60 2027-2028 real draft prospects from BBGM (tid == -2)
    prospects_out: list[dict[str, Any]] = []
    for p in bbgm.get("players", []):
        if p.get("tid") == -2 and p.get("ratings"):
            draft_year = (p.get("draft") or {}).get("year", 2027)
            if draft_year >= 2027:
                full_name = p.get("name") or f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()
                hgt_in = int(p.get("hgt", 79)) if isinstance(p.get("hgt"), (int, float)) else 79
                pos = map_pos(p.get("pos", "SF"), hgt_in)
                stats, ft = bbgm_to_24_stats(p["ratings"][-1], pos)
                ovr = clamp(compute_ovr(stats, pos) - 4, 60, 82)
                prospects_out.append({
                    "name": full_name,
                    "pos": pos,
                    "draftYear": draft_year,
                    "age": max(18, draft_year - (p.get("born") or {}).get("year", draft_year - 19)),
                    "heightIn": hgt_in,
                    "weightLbs": int(p.get("weight", 210)),
                    "ovr": ovr,
                    "college": p.get("college", ""),
                })
    prospects_out.sort(key=lambda x: (x["draftYear"], -x["ovr"]))

    payload = {
        "meta": {
            "season": "2026-27",
            "generatedAt": "2026-11-30",
            "sources": ["ESPN Live 2026-27 Rosters", "NBA 2K26 Ratings", "BBGM Real NBA Rosters"],
            "teamCount": len(teams_out),
            "playerCount": len(players_out),
        },
        "teams": teams_out,
        "players": players_out,
        "draftProspects": prospects_out[:120],
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    size_kb = OUT_FILE.stat().st_size / 1024
    print(f"\n4/4 DONE! Wrote {OUT_FILE} ({size_kb:.1f} KB)")
    print(f"Teams: {len(teams_out)} | Active Players: {len(players_out)} | Draft Prospects: {len(prospects_out[:120])}")
    print(f"Rating Sources -> NBA 2K26: {matched_2k}, BBGM: {matched_bbgm}, Rookie Fallback: {fallback_count}")
    top10 = sorted(players_out, key=lambda p: -p["ovr"])[:10]
    print("Top 10 OVR players:")
    for p in top10:
        print(f"  {p['ovr']} | #{p['jersey']:<2} {p['name']} ({p['teamId']}, {p['pos']}) | Badges: {p['badges']}")


if __name__ == "__main__":
    main()
