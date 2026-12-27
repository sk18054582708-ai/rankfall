"""Run two small lexical retrievers on a local BEIR SciFact archive. Python 3.9+, stdlib."""
import argparse
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile


def tokenize(text):
    return re.findall(r"[a-z0-9]+", text.lower())


class BM25:
    """Inverted index with positive IDF and a configurable title weight."""

    def __init__(self, corpus, copies):
        self.index = defaultdict(list)
        self.length = {}
        for doc in corpus:
            doc_id = doc["_id"]
            tokens = tokenize(doc["title"]) * copies + tokenize(doc["text"])
            self.length[doc_id] = len(tokens)
            for term, tf in Counter(tokens).items():
                self.index[term].append((doc_id, tf))
        self.n = len(self.length)
        self.average = sum(self.length.values()) / self.n

    def search(self, query, depth=30, k1=1.2, b=0.75):
        scores = defaultdict(float)
        for term in sorted(set(tokenize(query))):
            postings = self.index.get(term, ())
            df = len(postings)
            idf = math.log1p((self.n - df + 0.5) / (df + 0.5))
            for doc_id, tf in postings:
                norm = 1 - b + b * self.length[doc_id] / self.average
                scores[doc_id] += idf * tf * (k1 + 1) / (tf + k1 * norm)
        return sorted(scores, key=lambda d: (scores[d], d), reverse=True)[:depth]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="BEIR scifact.zip")
    parser.add_argument("output", type=Path, help="Local JSONL file for rankfall")
    args = parser.parse_args()
    with ZipFile(args.archive) as data:
        def records(name):
            with data.open("scifact/" + name) as f:
                return [json.loads(line) for line in f]
        corpus = records("corpus.jsonl")
        queries = {row["_id"]: row["text"] for row in records("queries.jsonl")}
        labels = defaultdict(dict)
        lines = data.read("scifact/qrels/test.tsv").decode().splitlines()
        for line in lines[1:]:
            qid, doc_id, grade = line.split()
            labels[qid][doc_id] = int(grade)

    baseline = BM25(corpus, 1)
    candidate = BM25(corpus, 4)
    titles = {doc["_id"]: " ".join(doc["title"].split()) or doc["_id"] for doc in corpus}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as handle:
        for qid, relevant in labels.items():
            text = " ".join(queries[qid].split())
            length = len(tokenize(text))
            group = "Short (1-8)" if length <= 8 else "Medium (9-15)" if length <= 15 else "Long (16+)"
            a, b = baseline.search(text), candidate.search(text)
            row = dict(id=qid, query=text, relevant=relevant, slice=group, baseline=a, candidate=b,
                       titles={d: titles[d] for d in sorted(set(a) | set(b) | set(relevant))})
            print(json.dumps(row, ensure_ascii=False), file=handle)
    print(f"{len(corpus)} documents, {len(labels)} queries -> {args.output}")


if __name__ == "__main__":
    main()
