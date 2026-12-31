"""The opening film has no sound track of its own: opening.ogg has to ship, be allowed to play, and stop."""
from pathlib import Path
import hashlib
import struct
import unittest

ROOT = Path(__file__).resolve().parents[1]


class OpeningSoundTests(unittest.TestCase):
    def setUp(self):
        self.ogg = (ROOT / 'ui/opening.ogg').read_bytes()
        self.js = (ROOT / 'ui/opening.js').read_text(encoding='utf-8')

    def test_sound_outlasts_the_film_and_stays_small(self):
        self.assertIn(b'OpusHead', self.ogg)
        self.assertLess(len(self.ogg), 400_000)
        seconds = struct.unpack('<q', self.ogg[self.ogg.rindex(b'OggS') + 6:][:8])[0] / 48000
        self.assertTrue(9.3 < seconds < 12, seconds)

    def test_asset_is_reviewed(self):
        self.assertIn(hashlib.sha256(self.ogg).hexdigest(), (ROOT / 'scripts/check_secrets.py').read_text(encoding='utf-8'))

    def test_chromium_is_told_it_may_play_before_the_first_click(self):
        main = (ROOT / 'src/main.py').read_text(encoding='utf-8')
        self.assertIn('PlaybackRequiresUserGesture, False)', main)
        self.assertLess(main.index('PlaybackRequiresUserGesture'), main.index('view.load(url)'))

    def test_sound_stops_with_the_opening(self):
        for line in ('if (!film) hush();', 'if (document.hidden) hush();', 'await video.play(); sing();'):
            self.assertIn(line, self.js)


if __name__ == '__main__':
    unittest.main()
