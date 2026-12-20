"""Offline browser regression test. Requires Python Playwright and Chromium.
Run with `python tests/test_bookmarklets.py` after `playwright install chromium`.
"""
import os
from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
USER = '<div class="mt-5"><div style="font-size:18px"><p class="mt-1">응.</p></div></div>'
REPLY = (
    '<div class="mt-5"><div class="text-sm">'
    '<span><span><i>바람이 불었다.</i></span><br>“왔어?”</span>'
    '<div role="toolbar"><button>공유</button></div></div></div>'
)
STATUS = (
    '<div class="mt-5"><p>같이 가자.</p>'
    '<details><summary>상태창</summary><p>소지금</p></details><sub>요약</sub></div>'
)


class TestBookmarks(unittest.TestCase):
    def test_exports(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
            installer = browser.new_page()
            installer.goto((ROOT / 'index.html').as_uri())
            for name, suffix in [('basic', ''), ('clean', '-clean')]:
                url = installer.locator('#drag-' + name).get_attribute('href')
                source = (ROOT / f'bookmarklet{suffix}.js').read_text(encoding='utf-8')
                saved = (ROOT / f'bookmarklet{suffix}-min.txt').read_text(encoding='utf-8')
                self.assertEqual(url, saved.strip())
                for variant, code in [('source', source), ('bookmark', url)]:
                    with self.subTest(mode=name, variant=variant):
                        page = browser.new_page(accept_downloads=True)
                        page.route('**/*', lambda route: route.abort())
                        page.set_content(
                            '<div style="height:300px;overflow-y:auto"><section style="min-height:600px">'
                            + REPLY + USER + REPLY + STATUS
                            + '<div style="font-size:18px"><p>혼합</p><span> 문장</span></div>'
                            + '<p hidden>숨김</p><textarea>미전송</textarea></section></div>'
                        )
                        # Keep real DOM and download behavior, shorten only the loading waits.
                        page.evaluate('() => { const wait = window.setTimeout; '
                                      'window.setTimeout = fn => wait(fn, 0); }')
                        with page.expect_download(timeout=5000) as result:
                            if variant == 'source':
                                page.add_script_tag(content=code)
                            else:
                                page.evaluate('''url => {
                                    const link = document.createElement('a');
                                    link.href = url;
                                    document.body.append(link);
                                    link.click();
                                }''', code)
                        download = result.value
                        self.assertEqual('_clean_' in download.suggested_filename, name == 'clean')
                        status = '같이 가자.' + ('\n상태창\n소지금\n요약' if name == 'basic' else '')
                        reply = '바람이 불었다.\n“왔어?”'
                        expected = '\n\n'.join([reply, '응.', reply, status, '혼합\n문장'])
                        self.assertEqual(download.path().read_bytes(), expected.encode('utf-8-sig'))
                        page.close()
            browser.close()


if __name__ == '__main__':
    unittest.main()
