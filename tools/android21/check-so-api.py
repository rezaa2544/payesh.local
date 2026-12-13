#!/usr/bin/env python3
"""Row 168: every native library in the APK must load on Android 5.0 (API 21).

Reads each ELF shared object (no external tools: pure Python ELF parser), lists the
dynamic symbols it imports, and looks them up in bionic's symbol maps
(libc/libm/libdl .map.txt, which record the API level that introduced each symbol,
per architecture). A library that imports a symbol introduced after --api fails to
load there ("cannot locate symbol"), so any such import is an error. Below API 23 every
library must also carry a System V DT_HASH table (Android 5.x linkers cannot use GNU hash).

usage: check-so-api.py [--api 21] [--maps DIR] FILE.so|FILE.apk ...
  --maps DIR   directory with libc.map.txt, libm.map.txt, libdl.map.txt (downloaded
               from android.googlesource.com when missing)
An import is also satisfied by a library bundled in the same directory that the importer
lists in DT_NEEDED (row 168: libpayeshw21.so next to the 64-bit libflutter.so).
Prints SO-API-OK on success; exit 1 otherwise.
"""
import argparse
import base64
import io
import os
import re
import struct
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

BIONIC = 'https://android.googlesource.com/platform/bionic/+/refs/heads/main/{}.map.txt?format=TEXT'
MAPS = {'libc': 'libc/libc', 'libm': 'libm/libm', 'libdl': 'libdl/libdl'}
MAP_SENTINELS = {'libc': ('malloc', 'printf'), 'libm': ('sin', 'cos'), 'libdl': ('dlopen', 'dlsym')}
# Coarse truncation guards, not a cryptographic authenticity check.
MIN_MAP_SYMBOLS = {'libc': 500, 'libm': 100, 'libdl': 8}
MAX_DOWNLOAD_ATTEMPTS = 3
VERSION_API = {'LIBC': 9, 'LIBC_N': 24, 'LIBC_O': 26, 'LIBC_P': 28, 'LIBC_Q': 29, 'LIBC_R': 30,
               'LIBC_S': 31, 'LIBC_T': 33, 'LIBC_U': 34, 'LIBC_V': 35, 'LIBC_W': 36}
MACHINE = {40: 'arm', 183: 'arm64', 3: 'x86', 62: 'x86_64'}
# Symbols every Android linker provides itself, or that only exist in the toolchain runtime.
LINKER = {'__cxa_finalize', '__cxa_atexit', 'dl_iterate_phdr', 'dladdr', 'dlclose', 'dlerror',
          'dlopen', 'dlsym', '__aeabi_unwind_cpp_pr0', '__aeabi_unwind_cpp_pr1', '__gnu_Unwind_Find_exidx'}


def validate_map(lib, data):
    """Reject incomplete upstream or cached maps; missing maps must not pass a gate."""
    text = data.decode('utf-8')
    if not re.search(r'^\w+\s*\{', text, re.MULTILINE):
        raise ValueError('%s symbol map has no version block' % lib)
    for symbol in MAP_SENTINELS[lib]:
        if not re.search(r'^\s*' + re.escape(symbol) + r';', text, re.MULTILINE):
            raise ValueError('%s symbol map missing %s' % (lib, symbol))
    if not re.search(r'^}\s*(?:\w+)?;', text, re.MULTILINE):
        raise ValueError('%s symbol map has no closing version block' % lib)
    symbols = re.findall(r'^\s+[A-Za-z_]\w*;\s*(?:#.*)?$', text, re.MULTILINE)
    if len(symbols) < MIN_MAP_SYMBOLS[lib]:
        raise ValueError('%s symbol map unexpectedly short (%d symbols)' % (lib, len(symbols)))
    return text


def download_map(lib, path):
    for attempt in range(MAX_DOWNLOAD_ATTEMPTS):
        try:
            with urllib.request.urlopen(BIONIC.format(path), timeout=60) as response:
                encoded = b''.join(response.read().split())
            data = base64.b64decode(encoded, validate=True)
            validate_map(lib, data)
            return data
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == MAX_DOWNLOAD_ATTEMPTS - 1:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == MAX_DOWNLOAD_ATTEMPTS - 1:
                raise
        print('bionic %s temporarily unavailable; retry %d/%d' % (lib, attempt + 1, MAX_DOWNLOAD_ATTEMPTS - 1), file=sys.stderr)
        time.sleep(2 ** (attempt + 1))
    raise RuntimeError('unreachable download retry state')


def load_maps(d):
    os.makedirs(d, exist_ok=True)
    table = {}
    for lib, path in MAPS.items():
        f = os.path.join(d, lib + '.map.txt')
        if not os.path.isfile(f):
            data = download_map(lib, path)
            # Do not leave a partial file which a future invocation might trust.
            fd, tmp = tempfile.mkstemp(prefix=lib + '.', suffix='.tmp', dir=d)
            try:
                with os.fdopen(fd, 'wb') as out:
                    out.write(data)
                os.replace(tmp, f)
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)
        with open(f, 'rb') as infile:
            content = validate_map(lib, infile.read())
        version_api = None
        for line in content.splitlines():
            m = re.match(r'^(\w+)\s*\{(.*)', line)
            if m:
                intro = re.search(r'introduced=(\d+)', m.group(2))
                version_api = VERSION_API.get(m.group(1), int(intro.group(1)) if intro else 9)
                continue
            m = re.match(r'^\s+([A-Za-z_]\w*);\s*(#.*)?$', line)
            if m and version_api is not None:
                comment = m.group(2) or ''
                api = version_api
                g = re.search(r'introduced=(\d+)', comment)
                if g:
                    api = max(api, int(g.group(1)))
                per = {k: int(v) for k, v in re.findall(r'introduced-(arm|arm64|x86|x86_64)=(\d+)', comment)}
                arches = re.findall(r'\b(arm|arm64|x86|x86_64)\b', comment.split('introduced')[0]) if comment else []
                table.setdefault(m.group(1), []).append((api, per, set(arches)))
    return table


def elf_imports(data):
    arch, imports, needed, _ = elf_symbols(data)
    return arch, imports, needed


def elf_symbols(data):
    """(arch, [(undefined name, weak)], needed, {defined dynamic symbol names})."""
    if data[:4] != b'\x7fELF':
        raise ValueError('not an ELF file')
    is64 = data[4] == 2
    end = '<' if data[5] == 1 else '>'
    if is64:
        e_machine = struct.unpack_from(end + 'H', data, 18)[0]
        e_shoff, = struct.unpack_from(end + 'Q', data, 40)
        e_shentsize, e_shnum = struct.unpack_from(end + 'HH', data, 58)
    else:
        e_machine = struct.unpack_from(end + 'H', data, 18)[0]
        e_shoff, = struct.unpack_from(end + 'I', data, 32)
        e_shentsize, e_shnum = struct.unpack_from(end + 'HH', data, 46)
    secs = []
    for i in range(e_shnum):
        o = e_shoff + i * e_shentsize
        if is64:
            name, typ, flags, addr, off, size, link, info, align, entsize = struct.unpack_from(end + 'IIQQQQIIQQ', data, o)
        else:
            name, typ, flags, addr, off, size, link, info, align, entsize = struct.unpack_from(end + 'IIIIIIIIII', data, o)
        secs.append((typ, off, size, link, entsize))
    imports, needed, defined = [], [], set()
    for typ, off, size, link, entsize in secs:
        if typ == 11:  # SHT_DYNSYM
            stro = secs[link][1]
            for j in range(1, size // entsize):
                o = off + j * entsize
                if is64:
                    st_name, st_info, st_other, st_shndx = struct.unpack_from(end + 'IBBH', data, o)
                else:
                    st_name, = struct.unpack_from(end + 'I', data, o)
                    st_info, st_other, st_shndx = struct.unpack_from(end + 'BBH', data, o + 12)
                bind = st_info >> 4
                n = data[stro + st_name: data.index(b'\0', stro + st_name)].decode()
                if st_shndx == 0 and bind in (1, 2):  # undefined GLOBAL/WEAK
                    imports.append((n, bind == 2))
                elif st_shndx != 0 and bind in (1, 2) and n:
                    defined.add(n)
        if typ == 6:  # SHT_DYNAMIC
            stro = secs[link][1]
            step = 16 if is64 else 8
            for o in range(off, off + size, step):
                tag, val = struct.unpack_from(end + ('qQ' if is64 else 'iI'), data, o)
                if tag == 0:
                    break
                if tag == 1:
                    needed.append(data[stro + val: data.index(b'\0', stro + val)].decode())
    return MACHINE.get(e_machine, str(e_machine)), imports, needed, defined


def min_api(entries, arch):
    best = None
    for api, per, arches in entries:
        if arches and arch not in arches:
            continue
        a = max(api, per.get(arch, 0))
        best = a if best is None else min(best, a)
    return best


def sysv_hash_problem(data):
    """None if the library has a usable System V DT_HASH, else why not. Android before 6.0
    (API 21/22) only looks symbols up through DT_HASH ("empty/missing DT_HASH ... built with
    --hash-style=gnu?"); DT_GNU_HASH alone is accepted from API 23."""
    is64 = data[4] == 2
    end = '<' if data[5] == 1 else '>'
    if is64:
        phoff, shoff = struct.unpack_from(end + 'QQ', data, 32)
        phentsize, phnum, shentsize, shnum = struct.unpack_from(end + 'HHHH', data, 54)
    else:
        phoff, shoff = struct.unpack_from(end + 'II', data, 28)
        phentsize, phnum, shentsize, shnum = struct.unpack_from(end + 'HHHH', data, 42)
    loads, dynamic = [], None
    for i in range(phnum):
        o = phoff + i * phentsize
        if is64:
            t, _, off, va, _, fsz, _, _ = struct.unpack_from(end + 'IIQQQQQQ', data, o)
        else:
            t, off, va, _, fsz, _, _, _ = struct.unpack_from(end + 'IIIIIIII', data, o)
        if t == 1:
            loads.append((off, va, fsz))
        elif t == 2:
            dynamic = (off, fsz)
    if dynamic is None:
        return 'no PT_DYNAMIC'
    hash_va = None
    for o in range(dynamic[0], dynamic[0] + dynamic[1], 16 if is64 else 8):
        tag, val = struct.unpack_from(end + ('qQ' if is64 else 'iI'), data, o)
        if tag == 0:
            break
        if tag == 4:
            hash_va = val
    if hash_va is None:
        return 'no DT_HASH (GNU hash only: Android < 6.0 refuses to load it)'
    ho = next((off + hash_va - va for off, va, fsz in loads if va <= hash_va < va + fsz), None)
    if ho is None or ho + 8 > len(data):
        return 'DT_HASH 0x%x outside the loaded segments' % hash_va
    nbucket, nchain = struct.unpack_from(end + 'II', data, ho)
    nsym = None
    for i in range(shnum):
        o = shoff + i * shentsize
        if is64:
            _, typ, _, _, _, size, _, _, _, ent = struct.unpack_from(end + 'IIQQQQIIQQ', data, o)
        else:
            _, typ, _, _, _, size, _, _, _, ent = struct.unpack_from(end + 'IIIIIIIIII', data, o)
        if typ == 11 and ent:
            nsym = size // ent
    if nbucket == 0 or (nsym is not None and nchain != nsym) or ho + 8 + 4 * (nbucket + nchain) > len(data):
        return 'DT_HASH table invalid (nbucket=%d nchain=%d dynsym=%s)' % (nbucket, nchain, nsym)
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--api', type=int, default=21)
    ap.add_argument('--maps', default=os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'bionic-maps'))
    ap.add_argument('files', nargs='+')
    a = ap.parse_args()
    table = load_maps(a.maps)
    libs = []
    for f in a.files:
        if f.endswith(('.apk', '.aab', '.zip', '.jar')):
            with zipfile.ZipFile(f) as z:
                for n in z.namelist():
                    if n.endswith('.so'):
                        libs.append(('%s!%s' % (os.path.basename(f), n), z.read(n)))
        else:
            libs.append((f, open(f, 'rb').read()))
    if not libs:
        sys.exit('SO-API-FAIL no native libraries found')
    bad = 0
    # symbols defined by libraries bundled in the same directory (e.g. libpayeshw21.so next to
    # libflutter.so): they satisfy an import when the importer lists them in DT_NEEDED.
    parsed = [(name, elf_symbols(data)) for name, data in libs]
    provided = {}
    for name, (_, _, _, defined) in parsed:
        d, b = os.path.split(name.split('!')[-1])
        provided[(name.split('!')[0], d, b)] = defined
    for name, (arch, imports, needed, _) in parsed:
        own = {os.path.basename(n.split('!')[-1]) for n, _ in libs}
        src, d = name.split('!')[0], os.path.dirname(name.split('!')[-1])
        bundled = set()
        for n in needed:
            bundled |= provided.get((src, d, n), set())
        foreign = [n for n in needed if n not in ('libc.so', 'libm.so', 'libdl.so', 'liblog.so', 'libandroid.so',
                                                  'libEGL.so', 'libGLESv2.so', 'libGLESv3.so', 'libvulkan.so',
                                                  'libjnigraphics.so', 'libz.so', 'libOpenSLES.so', 'libmediandk.so',
                                                  'libnativewindow.so') and n not in own]
        problems = []
        for sym, weak in imports:
            if sym in LINKER or sym in bundled:
                continue
            e = table.get(sym)
            if e is None:
                continue  # defined by another bundled library or an NDK system library outside libc/libm/libdl
            api = min_api(e, arch)
            if api is not None and api > a.api and not weak:
                problems.append('%s(API %d)' % (sym, api))
        if a.api < 23:
            hp = sysv_hash_problem(dict(libs)[name])
            if hp:
                problems.append(hp)
        status = 'OK' if not problems else 'BAD'
        print('%-3s %s [%s] imports=%d needed=%s%s' % (status, name, arch, len(imports), ','.join(needed),
                                                         ('  > API %d: %s' % (a.api, ' '.join(sorted(problems)))) if problems else ''))
        if foreign:
            print('    note: NEEDED outside the NDK stable set: %s' % ','.join(foreign))
        bad += len(problems)
    if bad:
        print('SO-API-FAIL %d problems for API %d (imports newer than the API level / no DT_HASH)' % (bad, a.api))
        sys.exit(1)
    print('SO-API-OK %d libraries load on API %d' % (len(libs), a.api))


if __name__ == '__main__':
    main()
