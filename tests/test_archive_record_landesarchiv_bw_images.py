import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/archive_records'))
import archive_record_landesarchiv_bw as bw


class ViewerImagesTests(unittest.TestCase):
    def test_all_viewer_options_are_preserved_in_order(self):
        viewer = '''<input name="bildordner" value="/images/">
        <select name="originalBilddatei">
          <option value="1.jpg" selected>recto_Plica geschlossen</option>
          <option value="2.jpg">recto_Plica offen</option>
          <option value="3.jpg">verso</option>
          <option value="4.jpg">fol. 3v-4r</option>
        </select><img src="thumbnail.php?scopeid_besta=2561">'''
        with patch.object(bw, 'fetch', return_value=('https://example.org/zoom.php', viewer)):
            url, fields, names, scope = bw.read_viewer(None, 'viewer', '1', '7-236225')
        self.assertEqual(names, ['1.jpg', '2.jpg', '3.jpg', '4.jpg'])
        self.assertEqual(len(bw.image_urls(url, fields, names, scope)), 4)

    def test_incomplete_list_does_not_silently_fall_back(self):
        viewer = '''<input name="bilddatei" value="1.jpg">
        <input name="anzahlbilder" value="5">
        <img src="thumbnail.php?scopeid_besta=2561">'''
        with patch.object(bw, 'fetch', return_value=('https://example.org/zoom.php', viewer)):
            with self.assertRaisesRegex(ValueError, 'declares 5 images'):
                bw.read_viewer(None, 'viewer', '1', '7-236152')


if __name__ == '__main__':
    unittest.main()
