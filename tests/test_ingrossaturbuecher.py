import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]
for folder in ('archive_search', 'archive_records', 'archive_images'):
    sys.path.insert(0, str(ROOT / 'scripts' / folder))

import archive_record_ingrossaturbuecher as ig
import download_selected_archive_image as images
import search_ingrossaturbuecher as search
from archive_record_storage import save_record

MIB = 'http://www.ingrossaturbuecher.de/fileadmin/digitalisate/MIB010/1.a_001r.jpg'


def record_page(signature='StA Wü, MIB 10 fol. 001', dating='8. Februar 1383[a]', scans=('001r', '001v')):
    figures = ''.join(
        f'<figure><a href="fileadmin/digitalisate/MIB010/{n}.a_{folio}.jpg" target="x">'
        f'<img src="thumb.jpg"/></a><figcaption>fol. {folio.lstrip("0")}</figcaption></figure>'
        for n, folio in enumerate(scans, 1))
    return f'''<div class="box identification"><h2>{signature}</h2>
        <p><strong>Datierung:</strong> {dating}</p></div>
        <p><strong>Ausstellungsorte:</strong></p><ul><li><a href="#">
          Aschaffenburg - Stadt : Aschaffenburg - Stadt</a> (Ausstellungsort)</li></ul>
        <div class="box contents"><h3>Inhalt</h3>
        <p><strong>Kopfregest:</strong></p><p>Kurzregest.</p>
        <p><strong>Vollregest:</strong></p><p>Hans von Rosen<em>berg</em> (<em>Rosinberg</em>)
        bürgt.</p><p>Zweiter Absatz.</p>
        <p><strong>Fußnotenapparat:</strong></p><p>[a] Anmerkung.</p>
        <h3>Quellenansicht</h3><div id="scans">{figures}</div><div id="zoomcontainer"></div></div>'''


class Records(unittest.TestCase):
    def test_parses_text_date_place_and_scans(self):
        record = ig.parse_record(record_page(), '98')
        entry = record['entries'][0]
        self.assertEqual((record['date'], record['place']), ('1383-02-08', 'Aschaffenburg'))
        self.assertEqual(entry['source'], 'StA Wü, MIB 10 fol. 001')
        self.assertEqual(entry['url'], 'https://www.ingrossaturbuecher.de/id/source/98')
        self.assertEqual(entry['german'], 'Kurzregest.\n\nHans von Rosenberg (Rosinberg) bürgt.\n\n'
                                          'Zweiter Absatz.\n\nFußnotenapparat: [a] Anmerkung.')
        self.assertEqual([image['src'].rsplit('/', 1)[1] for image in entry['img']],
                         ['1.a_001r.jpg', '2.a_001v.jpg'])

    def test_dating_forms(self):
        for dating, expected in {
                '8. Februar 1383': '1383-02-08', '25. Oktobr 1346': '1346-10-25', '1346': '1346',
                '1378- 1383[a]': '1378-1383', '1333 bis 1336': '1333-1336', '(22. Februar) 1342': '1342-02-22',
                '12. bis 24. Juli 1336': '1336-07-12/1336-07-24', 'Juli oder August 1334': '1334-07/1334-08',
                '': '9999'}.items():
            with self.subTest(dating=dating):
                self.assertEqual(ig.parse_date(dating), expected)

    def test_qualified_dating_is_retained_in_text(self):
        record = ig.parse_record(record_page(dating='Vor 1346'), '1')
        self.assertIn('Vermerke: Datierung im Regest: Vor 1346', record['entries'][0]['german'])

    def test_empty_source_page_uses_search_details(self):
        requested = []

        def get(url):
            requested.append(url)
            return '<html></html>' if '/id/source/' in url else record_page()

        ig.record_page('5', get)
        self.assertEqual(len(requested), 2)
        self.assertIn('searchdetails', requested[1])

    def test_permanent_http_500_fails_without_long_backoff(self):
        error = HTTPError('https://example.org', 500, 'error', {}, io.BytesIO())
        with patch.object(ig, 'urlopen', side_effect=error) as request, patch.object(ig.time, 'sleep') as sleep:
            with self.assertRaises(ig.UnavailableRecord):
                ig.get_page(ig.record_url('300'))
        self.assertEqual(request.call_count, 2)
        sleep.assert_called_once_with(ig.RECORD_RETRY_DELAY)


class Merging(unittest.TestCase):
    def import_into(self, existing, incoming):
        with tempfile.TemporaryDirectory() as directory:
            documents = Path(directory)
            (documents / '1383-02-08.json').write_text(
                json.dumps({'date': '1383-02-08', 'entries': [existing]}), encoding='utf-8')
            path, updated = save_record(incoming, documents)
            return updated, json.loads(path.read_text(encoding='utf-8'))['entries'][0]

    def test_merges_prefixed_mib_signature_without_duplicating_citation_or_scan(self):
        existing = {'source': 'Institut, StA Wü, MIB 10 fol. 001', 'url': 'https://www.monasterium.net/x',
                    'german': 'Other wording', 'img': [{'src': MIB, 'deleted': True}]}
        incoming = ig.parse_record(record_page(scans=('001r',)), '98')
        incoming['entries'][0]['img'] = [{'src': MIB.replace('http:', 'https:')}]
        updated, entry = self.import_into(existing, incoming)
        self.assertTrue(updated)
        self.assertEqual(entry['source'], existing['source'])
        self.assertEqual(entry['url'], [existing['url'], 'https://www.ingrossaturbuecher.de/id/source/98'])
        self.assertEqual(entry['img'], [{'src': MIB, 'deleted': True}])

    def test_merges_the_same_printed_regest(self):
        existing = {'source': 'RIplus Regg. EB Mainz 2,1 n. 1127', 'german': 'Other wording'}
        incoming = ig.parse_record(record_page(signature='Vigener, RggEbMz Nr. 1127'), '7733')
        self.assertTrue(self.import_into(existing, incoming)[0])

    def test_keeps_different_source_numbers_apart(self):
        existing = {'source': 'StA Wü, MIB 10 fol. 001',
                    'url': 'https://www.ingrossaturbuecher.de/index.php?id=1&tx_hisodat_sources%5Bsource%5D=97'}
        incoming = ig.parse_record(record_page(), '98')
        self.assertFalse(self.import_into(existing, incoming)[0])

    def test_matches_legacy_url_form_of_the_same_record(self):
        existing = {'url': 'http://www.ingrossaturbuecher.de/index.php?id=1&tx_hisodat_sources%5Bsource%5D=98'}
        self.assertTrue(self.import_into(existing, ig.parse_record(record_page(), '98'))[0])


class Search(unittest.TestCase):
    FORM = ('<form name="expertsearch" action="index.php?id=210&amp;x=1">'
            '<input type="hidden" name="tx_hisodat_search[__hmac]" value="a&quot;b"/></form>')

    @staticmethod
    def results(total, *ids, pages=()):
        links = ''.join(f'<a href="index.php?tx_hisodat_search%5BcurrentPage%5D={n}&amp;cHash=x">{n}</a>'
                        for n in pages)
        rows = ''.join(f'<div id="hisodat-{i}" class="box listbox"><h3><a>Sig {i}</a></h3>'
                       f'<p><strong>Datierung:</strong> 1. Mai 1400</p></div>' for i in ids)
        return f'Ihre Suche hat {total} Treffer ergeben.{links}{rows}'

    def test_posts_exact_phrase(self):
        url, data = search.form_request(self.FORM, 'von Rosenberg')
        self.assertEqual(url, 'https://www.ingrossaturbuecher.de/index.php?id=210&x=1')
        fields = dict(data)
        self.assertEqual(fields['tx_hisodat_search[__hmac]'], 'a"b')
        self.assertEqual(fields['tx_hisodat_search[searchstrings][0][type]'], '2')
        self.assertEqual(fields['tx_hisodat_search[searchstrings][0][searchwords]'], 'von Rosenberg')

    def test_follows_pages_and_caches_complete_results(self):
        with tempfile.TemporaryDirectory() as directory:
            client = search.Client(1, Path(directory))
            pages = [self.FORM, self.results(2, 1, pages=[2]), self.results(2, 2)]
            with patch.object(client, 'request', side_effect=pages):
                rows, total = client.search('name', None)
            self.assertEqual((total, [row['id'] for row in rows]), (2, ['1', '2']))
            with patch.object(client, 'request') as request:
                self.assertTrue(client.exists('name'))
            request.assert_not_called()

    def test_empty_and_unreadable_results(self):
        self.assertEqual(search.parse_results('Nichts gefunden!'), ([], 0))
        with self.assertRaises(ValueError):
            search.parse_results('<html></html>')

    def test_skip_existing_and_continue_past_unavailable_record(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'data/documents').mkdir(parents=True)
            (root / 'data/documents/1400.json').write_text(json.dumps(
                {'date': '1400', 'entries': [{'source': 'Institut, Sig 1'}]}), encoding='utf-8')
            (root / 'data/documents/a.json').write_text(json.dumps(
                {'date': '1400-05-01', 'entries': [{'source': 'Sig 1'}]}), encoding='utf-8')
            rows = [{'id': i, 'url': ig.record_url(i), 'title': f'Sig {i}', 'date': '1400-05-01'}
                    for i in ('1', '2', '3')]
            store = search.ResultsStore
            with patch.object(search, 'ResultsStore', side_effect=lambda name: store(name, root / 'r.json')), \
                    patch.object(search, 'ROOT', root), patch.object(search.Client, 'wait'), \
                    patch.object(search.Client, 'search', return_value=(rows, 3)), \
                    patch.object(ig, 'create_record',
                                 side_effect=[ig.UnavailableRecord('broken'), (root / 'x.json', False)]) as create, \
                    patch.object(sys, 'argv', ['search', 'name', '--skip-existing', '--delay', '1',
                                               '--cache-dir', str(root / 'cache')]), \
                    contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(search.main(), 0)
            self.assertEqual([call.args[0] for call in create.call_args_list], [ig.record_url('2'), ig.record_url('3')])


class Images(unittest.TestCase):
    URL = 'https://www.ingrossaturbuecher.de/id/source/98'

    def resolve(self, url=URL, scans=('075v', '076r'), **selection):
        with patch.object(images, 'ingrossaturbuecher_page', return_value=record_page(scans=scans)):
            return images.resolve(url, images.Client(), **selection)

    def test_selects_by_folio_or_page(self):
        for selection in ({'folio': '76r'}, {'folio': 'fol. 076 r'}, {'page': 2}):
            with self.subTest(selection=selection):
                self.assertTrue(self.resolve(**selection).image_url.endswith('/MIB010/2.a_076r.jpg'))
        self.assertTrue(self.resolve(scans=('075v',)).image_url.endswith('/1.a_075v.jpg'))

    def test_requires_an_unambiguous_selection(self):
        for selection in ({}, {'folio': '99r'}, {'page': 3}):
            with self.subTest(selection=selection), self.assertRaisesRegex(images.DownloadError, '75v|folio'):
                self.resolve(**selection)

    def test_accepts_direct_scan_url(self):
        self.assertEqual(images.resolve(MIB, images.Client()).image_url, MIB)


if __name__ == '__main__':
    unittest.main()
