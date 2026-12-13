"""Fail-closed tests for the Android 21 bionic compatibility data source."""
import base64
import importlib.util
import io
import pathlib
import tempfile
import unittest
import urllib.error
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('check_so_api', ROOT / 'tools/android21/check-so-api.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def fake_map(symbols, extra):
    lines = ['LIBC {'] + ['  %s;' % symbol for symbol in symbols]
    lines += ['  fixture_%d;' % i for i in range(extra)]
    lines += ['  future_symbol; # introduced=30', '};']
    return ('\n'.join(lines) + '\n').encode()

MAPS = {
    'libc': fake_map(('malloc', 'printf'), 500),
    'libm': fake_map(('sin', 'cos'), 100),
    'libdl': fake_map(('dlopen', 'dlsym'), 8),
}

def response(data):
    return io.BytesIO(base64.b64encode(data))

def http_error(code):
    return urllib.error.HTTPError('https://android.googlesource.com/', code, 'test', {}, None)

class BionicMapTest(unittest.TestCase):
    @mock.patch.object(mod.time, 'sleep')
    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_503_then_valid_response_retries(self, get, sleep):
        get.side_effect = [http_error(503), response(MAPS['libc'])]
        self.assertEqual(mod.download_map('libc', 'libc/libc'), MAPS['libc'])
        self.assertEqual(get.call_count, 2)
        sleep.assert_called_once_with(2)

    @mock.patch.object(mod.time, 'sleep')
    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_repeated_503_fails_closed(self, get, sleep):
        get.side_effect = lambda *args, **kwargs: (_ for _ in ()).throw(http_error(503))
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(urllib.error.HTTPError):
                mod.load_maps(directory)
            self.assertEqual(list(pathlib.Path(directory).iterdir()), [])
        self.assertEqual(get.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    @mock.patch.object(mod.time, 'sleep')
    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_not_found_is_not_retried(self, get, sleep):
        get.side_effect = http_error(404)
        with self.assertRaises(urllib.error.HTTPError):
            mod.download_map('libc', 'libc/libc')
        self.assertEqual(get.call_count, 1)
        sleep.assert_not_called()

    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_malformed_response_never_enters_cache(self, get):
        get.return_value = io.BytesIO(b'not base64!')
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                mod.load_maps(directory)
            self.assertEqual(list(pathlib.Path(directory).iterdir()), [])

    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_incomplete_response_rejected(self, get):
        get.return_value = response(b'LIBC {\n  malloc;\n};\n')
        with self.assertRaisesRegex(ValueError, 'missing printf'):
            mod.download_map('libc', 'libc/libc')

    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_plausible_but_short_map_is_rejected(self, get):
        get.return_value = response(b'LIBC {\n  malloc;\n  printf;\n};\n')
        with self.assertRaisesRegex(ValueError, 'unexpectedly short'):
            mod.download_map('libc', 'libc/libc')

    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_unclosed_map_is_rejected(self, get):
        get.return_value = response(MAPS['libc'].replace(b'};', b''))
        with self.assertRaisesRegex(ValueError, 'no closing version block'):
            mod.download_map('libc', 'libc/libc')

    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_cached_truncated_map_is_not_silently_accepted(self, get):
        with tempfile.TemporaryDirectory() as directory:
            pathlib.Path(directory, 'libc.map.txt').write_bytes(b'')
            with self.assertRaisesRegex(ValueError, 'no version block'):
                mod.load_maps(directory)
        get.assert_not_called()

    @mock.patch.object(mod.urllib.request, 'urlopen')
    def test_valid_download_and_cached_parse_preserve_api_levels(self, get):
        get.side_effect = [response(MAPS[x]) for x in ('libc', 'libm', 'libdl')]
        with tempfile.TemporaryDirectory() as directory:
            table = mod.load_maps(directory)
            self.assertEqual(mod.min_api(table['future_symbol'], 'arm'), 30)
            self.assertIn('malloc', table)
            self.assertIn('sin', table)
            self.assertIn('dlopen', table)
            self.assertEqual(sorted(p.name for p in pathlib.Path(directory).iterdir()),
                             ['libc.map.txt', 'libdl.map.txt', 'libm.map.txt'])
            self.assertEqual(mod.load_maps(directory), table)
        self.assertEqual(get.call_count, 3)

if __name__ == '__main__':
    unittest.main()
