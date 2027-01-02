"""Check the shared responsive navigation on every generated route."""
import importlib.util
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import posixpath
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('course', ROOT / 'scripts/build-course.py')
course = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(course)


class Tags(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.tags = []
        self.feed(html)

    def handle_starttag(self, tag, attributes):
        self.tags.append((tag, dict(attributes)))


class NavigationTests(unittest.TestCase):
    def test_activity_menu_and_live_school_lesson_on_every_topic(self):
        pages = course.outputs()
        units = json.loads(course.CATALOGUE.read_text(encoding='utf-8'))['units']
        topics = [topic for unit in units for topic in unit['topics']]
        self.assertEqual((len(units), len(topics)), (8, 60))
        for topic in topics:
            with self.subTest(topic=topic['title']):
                html = pages[f"{course.COURSE}/{topic['file']}"]
                tags = Tags(html).tags
                cards = [a for t, a in tags if t == 'button' and 'activity-card' in a.get('class', '').split()]
                titles = re.findall(r'<span class="activity-card-title">([^<]+)</span>', html)
                self.assertEqual(titles, ['Slides', 'Quiz', 'Test', 'Crossword', 'Mix and Match', 'Shoot the answer', 'Wordsearch'])
                self.assertEqual(len(cards), len(titles))
                pilot = topic['file'] == course.EXISTING_TOPIC.split('/')[-1]
                self.assertEqual(html.count('class="activity-soon">Coming soon'), len(cards) - 1 - 6 * int(pilot))
                self.assertEqual(html.count('id="quiz-game"'), int(pilot))
                self.assertEqual(html.count('assets/quiz-game.mjs?'), int(pilot))
                self.assertEqual(cards[1].get('aria-controls'), 'quiz-game' if pilot else None)
                self.assertEqual('disabled' in cards[1], not pilot)
                self.assertEqual('disabled' in cards[2], not pilot)
                self.assertEqual(cards[2].get('aria-controls'), 'written-test' if pilot else None)
                self.assertEqual(html.count('id="written-test"'), int(pilot))
                self.assertEqual(html.count('assets/written-test.mjs?'), int(pilot))
                self.assertEqual(html.count('id="crossword-game"'), int(pilot))
                self.assertEqual(html.count('assets/crossword-game.mjs?'), int(pilot))
                self.assertEqual(cards[3].get('aria-controls'), 'crossword-game' if pilot else None)
                self.assertEqual(html.count('id="match-game"'), int(pilot))
                self.assertEqual(html.count('assets/match-game.mjs?'), int(pilot))
                self.assertEqual(html.count('assets/game-celebration.css?'), int(pilot))
                self.assertEqual(cards[4].get('aria-controls'), 'match-game' if pilot else None)
                self.assertEqual(html.count('id="shoot-game"'), int(pilot))
                self.assertEqual(html.count('assets/shoot-game.mjs?'), int(pilot))
                self.assertIn('Read the description and find the keyword.', html)
                self.assertEqual(html.count('id="wordsearch-game"'), int(pilot))
                self.assertEqual(html.count('assets/wordsearch-game.mjs?'), int(pilot))
                self.assertEqual(cards[6].get('aria-controls'), 'wordsearch-game' if pilot else None)
                self.assertEqual('disabled' in cards[6], not pilot)
                self.assertEqual(html.count('class="activity-card-top"><svg'), len(cards))
                self.assertEqual(html.count('topic-activities.css?'), 1)
                self.assertEqual([a for a in cards if 'disabled' not in a], cards if pilot else [cards[0]])
                self.assertEqual([a for a in cards if 'lesson-launch' in a['class'].split()], [cards[0]])
                self.assertEqual(cards[0]['aria-controls'], 'lesson-modal')
                self.assertEqual(cards[0]['data-lesson-src'], topic['lessonSrc'])
                self.assertEqual([a['href'] for t, a in tags if a.get('class') == 'lesson-open-link'],
                                 [topic['lessonSrc']])
                self.assertFalse(any('data-lesson-src' in a for a in cards[1:]))
                self.assertEqual(html.count('class="lesson-fullscreen"'), 1)
                self.assertEqual(html.count('id="lesson-modal"'), 1)
                self.assertNotIn('aria-label="Resource ', html)
                self.assertEqual(course.activity_menu_page(html), html)

    def test_foundations_keeps_its_keywords_alongside_the_activity_menu(self):
        page = course.outputs()[course.EXISTING_TOPIC]
        self.assertIn('aria-controls="keywords-modal"', page)
        self.assertIn('id="keywords-modal"', page)
        self.assertIn('concept-viewport.js?v=2', page)
        self.assertIn('Programming foundations', page)
        self.assertEqual(page.count('class="definition"'), 6)
        self.assertIn('class="topic-content"', page)

    def test_every_route_has_one_menu_and_loads_the_same_controller(self):
        pages = course.outputs()
        self.assertEqual(len(pages), 67)
        for route, html in pages.items():
            with self.subTest(route=route):
                tags = Tags(html).tags
                if route in {'index.html', 'login.html'}:
                    self.assertFalse(any('site-sidebar' in a.get('class', '').split() for _, a in tags))
                    self.assertFalse(any('site-navigation.js' in a.get('src', '') for _, a in tags))
                    continue
                for css in ['site-sidebar', 'site-mobile-header', 'sidebar-panel', 'sidebar-toggle', 'sidebar-close']:
                    self.assertEqual(sum(css in a.get('class', '').split() for _, a in tags), 1, css)
                ids = [a['id'] for _, a in tags if 'id' in a]
                self.assertEqual(len(ids), len(set(ids)))
                toggle = next(a for _, a in tags if 'sidebar-toggle' in a.get('class', '').split())
                self.assertEqual(toggle['aria-controls'], 'site-navigation')
                self.assertEqual(toggle['aria-expanded'], 'false')
                self.assertIn(toggle['aria-controls'], ids)
                scripts = [a for t, a in tags if t == 'script' and 'site-navigation.js' in a.get('src', '')]
                self.assertEqual(len(scripts), 1)
                self.assertIn('defer', scripts[0])
                self.assertTrue(scripts[0]['src'].endswith('site-navigation.js?v=1'))

    def test_account_link_survives_every_page_depth_and_matches_its_controller(self):
        pages = course.outputs()
        for name in ('results.html', 'markbook.html'):
            pages[name] = (ROOT / name).read_text(encoding='utf-8')
        self.assertEqual(len(pages), 69)
        for route, html in pages.items():
            with self.subTest(route=route):
                tags = Tags(html).tags
                account, = (a for t, a in tags if t == 'a' and a.get('class') == 'home-account')
                def relative_target(url):
                    return posixpath.normpath(posixpath.join(posixpath.dirname(route), urlsplit(url).path))
                self.assertEqual(relative_target(account['href']), 'login.html')
                self.assertIn('aria-label', account)
                self.assertEqual(sum(relative_target(a['href']) == 'assets/account-menu.css'
                                     for t, a in tags if t == 'link' and a.get('rel') == 'stylesheet'), 1)
                if not route.startswith(('courses/', 'concepts/')):
                    continue
                self.assertEqual(html.count('class="revision-account"'), 1)
                self.assertEqual(sum(relative_target(a['src']) == 'assets/home-account.mjs'
                                     for t, a in tags if t == 'script' and a.get('type') == 'module'), 1)
                self.assertLess(html.index('class="revision-account"'), html.index('class="site-sidebar"'))
                self.assertEqual(course.add_revision_account(html, route), html)

    def test_current_page_identity_and_all_local_navigation_links_survive(self):
        for route, html in course.outputs().items():
            with self.subTest(route=route):
                tags = Tags(html).tags
                current = [a for t, a in tags if t == 'a' and a.get('aria-current') == 'page']
                self.assertEqual(len(current), 1)
                destination = posixpath.normpath(posixpath.join(posixpath.dirname(route), current[0]['href']))
                self.assertEqual(destination, route)
                for tag, attrs in tags:
                    link = attrs.get('href') if tag in {'a', 'link'} else attrs.get('src') if tag in {'script', 'img'} else None
                    if not link or link.startswith('#'):
                        continue
                    url = urlsplit(link)
                    if url.scheme or url.netloc:
                        continue
                    target = ROOT / posixpath.normpath(posixpath.join(posixpath.dirname(route), url.path))
                    self.assertTrue(target.is_file(), str(target))


if __name__ == '__main__':
    unittest.main()
