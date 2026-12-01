"""Canonical full-window sink with durable revisions and replay guards."""
import argparse
from pymongo.errors import DuplicateKeyError
from m5.contracts import strict_json
from m5.mongo import connect
from m5.stream_data import normalize_record, same_business, timestamp
from m5.stream_distribution import validate_distribution

normalize = normalize_record


def ensure_indexes(collection):
    collection.create_index([('source', 1), ('pipeline_id', 1), ('date', -1),
                             ('window_start_utc', -1)], name='stream_recent_v2')
    collection.create_index([('source', 1), ('pipeline_id', 1), ('scope', 1),
                             ('window_start_utc', -1)], name='stream_scope_v2')


def _write(db, record, auto_revision, distribution=None):
    candidate = normalize(record)
    if distribution is not None:
        validate_distribution(distribution, record['metrics'])
    collection = db.stream_window_kpi
    ensure_indexes(collection)
    for _ in range(10):
        previous = collection.find_one({'_id': candidate['_id']})
        same = (previous is not None and same_business(previous, candidate) and
                (distribution is None or previous.get('departure_distribution') == distribution))
        if auto_revision:
            if same:
                return 'unchanged'
            revision = 1 if previous is None else int(previous.get('revision', 0)) + 1
            document = normalize({**record, 'revision': revision})
        else:
            document = candidate
            if previous is not None:
                old_revision = int(previous.get('revision', 0))
                if old_revision > document['revision']:
                    return 'stale_ignored'
                if old_revision == document['revision']:
                    if not same:
                        raise ValueError('Same window/revision has conflicting payload')
                    return 'replay_ignored'
        if distribution is not None:
            document['departure_distribution'] = distribution
            document['distribution_provenance'] = 'm4_window_state'
        if previous is None:
            try:
                collection.insert_one(document)
                return 'inserted'
            except DuplicateKeyError:
                continue
        result = collection.replace_one({'_id': document['_id'], 'revision': previous.get('revision')}, document)
        if result.matched_count:
            return 'updated'
    raise RuntimeError('Concurrent updates did not settle; retry the same full aggregate')


def write_window(db, record):
    """Explicit durable revision supplied by upstream/CLI."""
    return _write(db, record, auto_revision=False)


def write_full_aggregate(db, record, distribution=None):
    """Assign durable revisions for one active M4 query per pipeline/checkpoint.

    CAS prevents lost writes, but does not order unrelated Spark jobs.
    """
    return _write(db, {**record, 'revision': 0}, auto_revision=True, distribution=distribution)


def main():
    parser = argparse.ArgumentParser(description='Load full M4 windows with explicit revisions')
    parser.add_argument('--input', required=True)
    args = parser.parse_args()
    client, db = connect()
    try:
        with open(args.input, encoding='utf-8') as handle:
            for line in handle:
                print(write_window(db, strict_json(line)))
    finally:
        client.close()


if __name__ == '__main__':
    main()
