#!/usr/bin/env python3
"""Find cited passages or enumerate the entries to read for a systematic review."""

import argparse
from collections import defaultdict
from contextlib import closing
from difflib import get_close_matches
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import sys
import unicodedata

from document_paths import json_paths
from given_names import name_groups
from place_names import resolve_place_names


ROOT = Path(__file__).resolve().parents[1]
COLLECTIONS = ("documents", "books", "notes")
FIELDS = ("german", "latin", "english", "polish", "summary", "title", "subheading")
MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
INDEX_VERSION = b"3"

SCHEMA = """
CREATE TABLE IF NOT EXISTS state (fingerprint TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY, collection TEXT NOT NULL, date_start INTEGER, date_end INTEGER,
    reference TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS passages (
    id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entries(id),
    field TEXT NOT NULL, start INTEGER NOT NULL, body TEXT NOT NULL, digest BLOB NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS full_text USING fts5(words);
CREATE VIRTUAL TABLE IF NOT EXISTS entry_text USING fts5(words);
CREATE VIRTUAL TABLE IF NOT EXISTS vocabulary USING fts5vocab(full_text, 'row');
CREATE TABLE IF NOT EXISTS vectors (
    model TEXT NOT NULL, digest BLOB NOT NULL, vector BLOB NOT NULL,
    PRIMARY KEY (model, digest)
);
"""


def words(text):
    text = unicodedata.normalize("NFKD", text.casefold()).replace("ſ", "s")
    return re.findall(r"[^\W_]+", "".join(c for c in text if not unicodedata.combining(c)))


def year_bounds(date):
    if not isinstance(date, str):
        return None, None
    match = re.fullmatch(r"([0-9X]{4})(?:-\d\d(?:-\d\d)?)?(?:\s*[-–]\s*([0-9X]{4}))?", date)
    if not match or "9999" in match.groups():
        return None, None
    first, last = match.groups()
    return int(first.replace("X", "0")), int((last or first).replace("X", "9"))


def chunks(body):
    matches = list(re.finditer(r"\S+", body))
    start = 0
    while start < len(matches):
        end = min(start + 80, len(matches))
        if end < len(matches):
            # Prefer a nearby sentence or paragraph boundary.
            for boundary in range(end, start + 55, -1):
                gap = body[matches[boundary - 1].end():matches[boundary].start()]
                if "\n" in gap or matches[boundary - 1].group().endswith((".", "!", "?")):
                    end = boundary
                    break
        offset = matches[start].start()
        yield offset, body[offset:matches[end - 1].end()]
        if end == len(matches):
            break
        start = end - 12


def image_sources(images):
    if not isinstance(images, list):
        images = [images]
    sources = []
    for image in images:
        if isinstance(image, dict):
            image = None if image.get("deleted") is True else image.get("src")
        if isinstance(image, str) and image.strip():
            sources.append(image)
    return list(dict.fromkeys(sources))


def references(root, path, collection, record):
    if not isinstance(record, dict):
        raise ValueError(f"{path}: expected a JSON object")
    labels = record.get("label")
    if record.get("deleted") is True or labels == "delete" or (
        isinstance(labels, list) and "delete" in labels
    ):
        return
    entries = record.get("entries") or [record]
    for index, entry in enumerate(entries):
        pointer = "" if entry is record else f"/entries/{index}"
        date = entry.get("date") or (record.get("date") if collection == "documents" else None)
        kind = {"books": "book", "notes": "research note", "documents": "archival regest"}[collection]
        if collection == "documents" and record.get("transcribed"):
            kind = "transcribed document"
        if path.name == "ai_2026.json" and collection == "books":
            kind = "AI research notes"
        reference = {
            "ref": f"{path.relative_to(root).as_posix()}#{pointer}",
            "kind": kind,
            "date": date,
            "title": entry.get("title"),
            "book": record.get("book"),
            "source": entry.get("source") or record.get("source"),
            "url": entry.get("url") or record.get("url"),
        }
        if sources := image_sources(entry.get("img")):
            reference["images"] = sources
        yield entry, reference


def refresh(db, root):
    files = []
    fingerprint = sha256(INDEX_VERSION)
    for collection in COLLECTIONS:
        directory = root / "data" / collection
        for path in sorted(json_paths(directory, root / "data/documents/deleted")):
            content = path.read_bytes()
            fingerprint.update(path.relative_to(root).as_posix().encode() + b"\0")
            fingerprint.update(sha256(content).digest())
            files.append((collection, path, content))
    state = db.execute("SELECT fingerprint FROM state").fetchone()
    if state and state[0] == fingerprint.hexdigest():
        return

    for table in ("entry_text", "full_text", "passages", "entries", "state"):
        db.execute(f"DELETE FROM {table}")
    for collection, path, content in files:
        try:
            record = json.loads(content)
        except (ValueError, UnicodeError) as error:
            raise ValueError(f"{path}: {error}") from error
        for entry, reference in references(root, path, collection, record):
            entry_id = db.execute(
                "INSERT INTO entries VALUES (NULL, ?, ?, ?, ?)",
                (collection, *year_bounds(reference["date"]), json.dumps(reference, ensure_ascii=False)),
            ).lastrowid
            entry_words = []
            for field in FIELDS:
                body = entry.get(field)
                if not isinstance(body, str):
                    continue
                entry_words.extend(words(body))
                for offset, passage in chunks(body):
                    passage_id = db.execute(
                        "INSERT INTO passages VALUES (NULL, ?, ?, ?, ?, ?)",
                        (entry_id, field, offset, passage, sha256(passage.encode()).digest()),
                    ).lastrowid
                    db.execute("INSERT INTO full_text(rowid, words) VALUES (?, ?)",
                               (passage_id, " ".join(words(passage))))
            db.execute("INSERT INTO entry_text(rowid, words) VALUES (?, ?)",
                       (entry_id, " ".join(entry_words)))
    db.execute("DELETE FROM vectors WHERE digest NOT IN (SELECT digest FROM passages)")
    db.execute("INSERT INTO state VALUES (?)", (fingerprint.hexdigest(),))


def scope_filter(args):
    clauses, values = [], []
    if args.collection:
        clauses.append("e.collection IN (" + ", ".join("?" for _ in args.collection) + ")")
        values.extend(args.collection)
    for bound, condition in ((args.since, "e.date_end >= ?"), (args.until, "e.date_start <= ?")):
        if bound is not None:
            clauses.append(f"({condition} OR e.date_start IS NULL)" if args.include_undated else condition)
            values.append(bound)
    return " AND ".join(clauses) or "1", values


def name_variants(data, tokens, vocabulary):
    variants = [{token} for token in tokens]
    path = data / "names.md"
    if path.exists():
        for names, _ in name_groups(path.read_text(encoding="utf-8")):
            forms = {form[0] for name in names if len(form := words(name)) == 1}
            for token, options in zip(tokens, variants):
                if token in forms:
                    options.update(forms)
    phrases = []
    path = data / "places.json"
    if path.exists():
        for place in resolve_place_names(json.loads(path.read_bytes())):
            forms = [" ".join(words(form)) for form in place.get("variations", [])]
            if " ".join(tokens) in forms or " ".join(tokens) == place.get("id"):
                phrases.extend(forms)
    fuzzy = [
        options | set(get_close_matches(token, vocabulary, n=8, cutoff=0.74))
        if len(token) >= 4 else options
        for token, options in zip(tokens, variants)
    ]
    return variants, fuzzy, phrases


def expression(groups, operator):
    return operator.join("(" + " OR ".join(f'"{term}"' for term in sorted(group)) + ")" for group in groups)


def text_matches(db, match, scope, params, limit):
    if not match:
        return []
    return db.execute(f"""
        SELECT p.id, p.entry_id
        FROM full_text JOIN passages AS p ON p.id = full_text.rowid
        JOIN entries AS e ON e.id = p.entry_id
        WHERE full_text MATCH ? AND {scope}
        ORDER BY rank, p.id
        LIMIT ?
    """, (match, *params, limit)).fetchall()


def entry_matches(db, required, snippet_query, scope, params, limit):
    # Terms may appear far apart in a long entry. Select a matching passage
    # from each qualifying entry to show the reader where to start.
    return db.execute(f"""
        SELECT (
            SELECT full_text.rowid FROM full_text
            JOIN passages AS p ON p.id = full_text.rowid
            WHERE p.entry_id = e.id AND full_text MATCH ?
            ORDER BY rank, p.id LIMIT 1
        ), e.id
        FROM entry_text
        JOIN entries AS e ON e.id = entry_text.rowid
        WHERE entry_text MATCH ? AND {scope}
        ORDER BY rank, e.id LIMIT ?
    """, (snippet_query, required, *params, limit)).fetchall()


def vector_matches(db, query, scope, params, limit, cache):
    try:
        from fastembed import TextEmbedding
        import numpy as np
    except ImportError as error:
        raise ValueError("--semantic requires FastEmbed. See the Research section in README.md.") from error

    model = TextEmbedding(MODEL, cache_dir=str(cache), threads=4)
    candidates = db.execute(f"""
        SELECT p.id, p.entry_id, p.digest, p.body, v.vector FROM passages AS p
        JOIN entries AS e ON e.id = p.entry_id
        LEFT JOIN vectors AS v ON v.model = ? AND v.digest = p.digest
        WHERE {scope} AND p.field NOT IN ('title', 'subheading')
        ORDER BY p.id
    """, (MODEL, *params)).fetchall()
    if not candidates:
        return []
    missing = {digest: body for _, _, digest, body, vector in candidates if vector is None}
    if missing:
        print(f"Embedding {len(missing):,} passages locally; first run may download the model.", file=sys.stderr)
    vectors = {}
    if missing:
        embeddings = zip(missing, model.embed(missing.values()), strict=True)
        for count, (digest, vector) in enumerate(embeddings, 1):
            vector = np.asarray(vector, dtype="<f4")
            vectors[digest] = vector.tobytes()
            if count % 5000 == 0:
                print(f"Embedded {count:,} of {len(missing):,} passages.", file=sys.stderr)
        db.executemany("INSERT INTO vectors VALUES (?, ?, ?)",
                       ((MODEL, digest, vector) for digest, vector in vectors.items()))

    matrix = np.stack([np.frombuffer(vector or vectors[digest], dtype="<f4")
                       for _, _, digest, _, vector in candidates])
    question = next(model.embed([query]))
    scores = (matrix @ question) / np.maximum(np.linalg.norm(matrix, axis=1), 1e-12)
    matches, seen = [], set()
    for index in np.argsort(-scores, kind="stable"):
        passage, entry = candidates[index][:2]
        if entry in seen:
            continue
        matches.append((passage, entry))
        seen.add(entry)
        if len(matches) == limit:
            break
    return matches


def keyword_streams(db, args, scope, params):
    tokens = words(args.query)
    if not tokens:
        raise ValueError("the query must contain at least one word")
    budget = max(args.limit * 20, 200)
    if args.name:
        vocabulary = [term for term, in db.execute("SELECT term FROM vocabulary")]
        exact, fuzzy, phrases = name_variants(args.root / "data", tokens, vocabulary)
        known = expression(exact, " AND ")
        if phrases:
            known = f"({known}) OR " + expression([set(phrases)], " AND ")
        return {
            "name": text_matches(db, known, scope, params, budget),
            "similar spelling": text_matches(db, expression(fuzzy, " AND "), scope, params, budget),
        }
    groups = [{token} for token in tokens]
    required = expression(groups, " AND ")
    keywords = expression(groups, " OR ")
    return {
        "all terms": text_matches(db, required, scope, params, budget),
        "all terms in entry": entry_matches(db, required, keywords, scope, params, budget),
        "keywords": text_matches(db, keywords, scope, params, budget),
    }


def ranked_results(db, streams, limit):
    matches = defaultdict(dict)
    scores = defaultdict(float)
    for method, rows in streams.items():
        seen = set()
        for passage, entry in rows:
            if entry in seen:
                continue
            seen.add(entry)
            scores[entry] += 1 / (60 + len(seen))
            matches[entry].setdefault(passage, []).append(method)

    ranked = sorted(scores, key=lambda identifier: (-scores[identifier], identifier))[:limit]
    return passage_results(db, ((entry, matches[entry]) for entry in ranked))


def passage_results(db, entries):
    results = []
    for entry, passages in entries:
        reference, = db.execute("SELECT reference FROM entries WHERE id = ?", (entry,)).fetchone()
        result = json.loads(reference)
        result["matches"] = []
        for passage, methods in passages.items():
            field, offset, text = db.execute(
                "SELECT field, start, body FROM passages WHERE id = ?", (passage,)
            ).fetchone()
            result["matches"].append({"field": field, "offset": offset, "text": text, "methods": methods})
        results.append(result)
    return results


def follow(db, clues, scope, params):
    phrases = {" ".join(words(clue)) for clue in clues}
    if "" in phrases:
        raise ValueError("each clue must contain at least one word")
    rows = db.execute(f"""
        SELECT e.id, min(p.id)
        FROM full_text JOIN passages AS p ON p.id = full_text.rowid
        JOIN entries AS e ON e.id = p.entry_id
        WHERE full_text MATCH ? AND {scope}
        GROUP BY e.id
        ORDER BY e.date_start IS NULL, e.date_start, json_extract(e.reference, '$.date'), e.id
    """, (expression([phrases], " AND "), *params))
    return passage_results(db, ((entry, {passage: ["phrase"]}) for entry, passage in rows))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT, help="repository root")
    parser.add_argument("--cache", type=Path, help="SQLite cache path, relative to the repository by default")
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("search", "follow", "scope"):
        subparser = commands.add_parser(command)
        subparser.add_argument("--collection", choices=COLLECTIONS, action="append")
        subparser.add_argument("--from", dest="since", type=int, help="inclusive earliest year")
        subparser.add_argument("--to", dest="until", type=int, help="inclusive latest year")
        subparser.add_argument("--include-undated", action="store_true", help="include undated entries with year filters")
    search_parser = commands.choices["search"]
    search_parser.add_argument("query")
    search_parser.add_argument("--name", action="store_true", help="search for alternate spellings of a name")
    search_parser.add_argument("--semantic", action="store_true", help="return a separate vector result list")
    search_parser.add_argument("--limit", type=int, default=10, help="maximum results per list")
    commands.choices["follow"].add_argument(
        "clues", nargs="+", help="exact phrases or alternate spellings to find across the collection"
    )
    args = parser.parse_args(argv)
    args.root = args.root.resolve()
    args.cache = (args.cache or args.root / ".cache/research/index.sqlite").resolve()
    if args.since is not None and args.until is not None and args.since > args.until:
        parser.error("--from must be at or before --to")
    if args.command == "search" and args.limit < 1:
        parser.error("--limit must be positive")

    try:
        args.cache.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(args.cache, timeout=120)) as db:
            db.executescript(SCHEMA)
            with db:
                db.execute("BEGIN IMMEDIATE")
                refresh(db, args.root)
                scope, params = scope_filter(args)
                if args.command == "scope":
                    rows = db.execute(f"""
                        SELECT reference FROM entries AS e WHERE {scope}
                        ORDER BY e.date_start IS NULL, e.date_start, e.id
                    """, params)
                    entries = [json.loads(reference) for reference, in rows]
                    output = {"entry_count": len(entries), "entries": entries}
                elif args.command == "follow":
                    results = follow(db, args.clues, scope, params)
                    output = {"clues": args.clues, "entry_count": len(results), "results": results}
                else:
                    streams = keyword_streams(db, args, scope, params)
                    output = {"query": args.query, "results": ranked_results(db, streams, args.limit)}
                    if args.semantic:
                        rows = vector_matches(db, args.query, scope, params, args.limit,
                                              args.cache.parent / "models")
                        output["semantic_results"] = passage_results(
                            db, ((entry, {passage: ["semantic"]}) for passage, entry in rows)
                        )
    except (OSError, sqlite3.Error, ValueError) as error:
        print(f"Research query failed: {error}", file=sys.stderr)
        return 1
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
