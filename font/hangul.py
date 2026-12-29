# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.60.2", "brotli==1.2.1"]
# ///
"""Makes hangul.woff2, the letters of Korean that the plugin carries, out of D2Coding of NAVER, and OFL.txt, its license.

uv run font/hangul.py
"""
import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

RELEASE = "https://github.com/naver/d2codingfont/releases/download/VER1.4.0/D2Coding-Ver1.4.0-20261003.zip"
SHA256 = "17e2da5e2879006eb725b87943f7988736ef8b6c9f8b84bc8e3bdbcb8dd46744"
FONT = "D2Coding/D2Coding-Ver1.4.0-20261003.ttf"
# The syllables, and the single letters that one sees while typing. A syllable that is written as its parts (a name of a
# file on a Mac) is put together by the browser out of the same glyphs.
CHARACTERS = [*range(0xAC00, 0xD7A4), *range(0x3131, 0x3190)]
# The license reserves the name D2Coding for the font as NAVER made it.
NAME = "Inside Tab Terminal Hangul"
HERE = Path(__file__).parent

data = urllib.request.urlopen(RELEASE).read()
assert hashlib.sha256(data).hexdigest() == SHA256, "not the release that this was written for"
release = zipfile.ZipFile(io.BytesIO(data))
font = TTFont(io.BytesIO(release.read(FONT)))

options = subset.Options()
options.hinting = False
options.layout_features = []
options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
options.drop_tables += ["FFTM"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=CHARACTERS)
subsetter.subset(font)

names = font["name"]
version = names.getDebugName(5)
names.names = [name for name in names.names if (name.platformID, name.langID) == (3, 0x409)]
for number, text in {
    1: NAME,
    3: f"{NAME}, from D2Coding {version}",
    4: NAME,
    5: f"{version}; the letters of Korean only",
    6: NAME.replace(" ", ""),
}.items():
    names.setName(text, number, 3, 1, 0x409)

widths = {font["hmtx"][glyph][0] / font["head"].unitsPerEm for glyph in font.getBestCmap().values()}
assert widths == {1}, "each character is as wide as the font is high: fonts.ts counts on it"
font.flavor = "woff2"
font.recalcTimestamp = False
font.save(HERE / "hangul.woff2")
license_text = release.read("OFL.txt").decode("utf-8-sig").replace("\r\n", "\n").rstrip()
(HERE / "OFL.txt").write_text("\n".join(line.rstrip() for line in license_text.split("\n")) + "\n", "utf-8")
print(len(font.getBestCmap()), "characters,", (HERE / "hangul.woff2").stat().st_size // 1024, "KB")
