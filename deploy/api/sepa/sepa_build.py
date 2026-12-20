#!/usr/bin/env python3
"""Build a SEPA direct debit XML (pain.008) for sms-api.

Adapted from Stamm-Silberfuechse/sepa-tool (main.py): the same checks (IBAN mod 97, BIC, creditor id, mandate),
German transliteration and python-sepaxml with schema validation, but driven by JSON instead of a CSV and questions:

    stdin:  {"creditor": {"name", "iban", "bic", "creditor_id"}, "collection_date": "YYYY-MM-DD", "reference": "...",
             "seq_type": "OOFF", "schema": "pain.008.001.08",
             "payments": [{"key", "holder", "iban", "bic", "mandate_id", "mandate_date", "firstname", "amount_cents"}]}
    stdout: {"xml": "...", "count": n, "total_cents": n, "skipped": [{"key", "reason"}]}   or   {"error": "..."}
"""

import json
import re
import sys
from datetime import date, datetime

from sepaxml import SepaDD

SCHEMAS = ['pain.008.001.02', 'pain.008.001.08', 'pain.008.001.09', 'pain.008.001.10']
SEQUENCE_TYPES = ['OOFF', 'FRST', 'RCUR', 'FNAL']

# text-unidecode (sepaxml's clean=True) maps "ü" to "u"; German transliteration expects "ue"
UMLAUTS = {'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue'}
BIC_RE = re.compile(r'^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$')
CREDITOR_ID_RE = re.compile(r'^[A-Z]{2}[0-9]{2}[A-Za-z0-9]{3}[A-Za-z0-9+]{1,28}$')


def transliterate(text: str) -> str:
    def replace(match):
        umlaut, following = match.group(1), match.group(2)
        replacement = UMLAUTS[umlaut]
        # SILBERFUECHSE in all caps, but Fuerst in mixed case
        if umlaut.isupper() and not following.islower():
            return replacement.upper()
        return replacement

    return re.sub('([' + ''.join(UMLAUTS) + '])(?=(.?))', replace, text)


def iban_is_valid(iban: str) -> bool:
    """ISO 13616 mod-97 check of an IBAN without spaces."""
    if len(iban) < 15 or not iban[:2].isalpha() or not iban[2:].isalnum():
        return False
    rearranged = iban[4:] + iban[:4]
    return int(''.join(str(int(c, 36)) for c in rearranged)) % 97 == 1


def parse_date(value: str) -> date:
    for fmt in ('%Y-%m-%d', '%d.%m.%Y'):
        try:
            return datetime.strptime(value.strip(), fmt).date()
        except ValueError:
            pass
    raise ValueError(f'{value!r} ist kein Datum (JJJJ-MM-TT oder TT.MM.JJJJ)')


def creditor_config(c: dict) -> dict:
    iban = (c.get('iban') or '').replace(' ', '').upper()
    bic = (c.get('bic') or '').replace(' ', '').upper()
    creditor_id = (c.get('creditor_id') or '').replace(' ', '')
    problems = []
    if not (c.get('name') or '').strip():
        problems.append('Name des Zahlungsempfängers fehlt')
    if not iban_is_valid(iban):
        problems.append(f'IBAN {iban!r} ist keine gültige IBAN')
    if not BIC_RE.match(bic):
        problems.append(f'BIC {bic!r} ist keine gültige BIC')
    if not CREDITOR_ID_RE.match(creditor_id):
        problems.append(f'Gläubiger-ID {creditor_id!r} ist ungültig (z. B. DE98ZZZ09999999999)')
    if problems:
        raise ValueError('Gläubigerdaten: ' + '; '.join(problems))
    return {
        'name': transliterate(c['name'].strip()),
        'IBAN': iban,
        'BIC': bic,
        'creditor_id': creditor_id,
        'currency': 'EUR',
        'batch': True,
    }


def payment_of(p: dict, collection_date: date, reference: str, seq_type: str) -> dict:
    iban = (p.get('iban') or '').replace(' ', '').upper()
    if not iban:
        raise ValueError('keine IBAN')
    if not iban_is_valid(iban):
        raise ValueError(f'ungültige IBAN {iban}')
    mandate_id = (p.get('mandate_id') or '').strip()
    if not mandate_id:
        raise ValueError('keine Mandatsreferenz')
    holder = (p.get('holder') or '').strip()
    if not holder:
        raise ValueError('kein Kontoinhaber')
    try:
        mandate_date = parse_date(p.get('mandate_date') or '')
    except ValueError:
        raise ValueError(f'Mandatsdatum {p.get("mandate_date")!r} fehlt oder ist ungültig') from None
    cents = int(p.get('amount_cents') or 0)
    if cents <= 0:
        raise ValueError('Betrag ist 0')
    payment = {
        'name': transliterate(holder),
        'IBAN': iban,
        'amount': cents,
        'type': seq_type,
        'collection_date': collection_date,
        'mandate_id': mandate_id,
        'mandate_date': mandate_date,
        'description': transliterate(f'{reference} - {(p.get("firstname") or "").strip()}'.strip(' -'))[:140],
        'endtoend_id': 'NOTPROVIDED',
    }
    bic = (p.get('bic') or '').replace(' ', '').upper()
    if bic:
        payment['BIC'] = bic
    return payment


def build(request: dict) -> dict:
    schema = request.get('schema') or 'pain.008.001.08'
    seq_type = request.get('seq_type') or 'OOFF'
    if schema not in SCHEMAS:
        raise ValueError(f'unbekanntes Schema {schema}')
    if seq_type not in SEQUENCE_TYPES:
        raise ValueError(f'unbekannte Sequenz {seq_type}')
    collection_date = parse_date(request['collection_date'])
    reference = (request.get('reference') or '').strip()
    if not reference:
        raise ValueError('Verwendungszweck fehlt')
    sepa = SepaDD(creditor_config(request.get('creditor') or {}), schema=schema, clean=True)
    skipped, count, total = [], 0, 0
    for p in request.get('payments') or []:
        try:
            payment = payment_of(p, collection_date, reference, seq_type)
        except ValueError as e:
            skipped.append({'key': p.get('key'), 'reason': str(e)})
            continue
        sepa.add_payment(payment)
        count += 1
        total += payment['amount']
    if count == 0:
        raise ValueError('Keine Lastschrift möglich: alle Einträge wurden übersprungen.')
    xml = sepa.export(validate=True, pretty_print=True)
    return {'xml': xml.decode('utf-8'), 'count': count, 'total_cents': total, 'skipped': skipped}


if __name__ == '__main__':
    try:
        result = build(json.load(sys.stdin))
    # every problem goes back to sms-api as a message
    except Exception as e:
        result = {'error': str(e)}
    json.dump(result, sys.stdout)
