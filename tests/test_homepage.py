"""Verify the public homepage and signed-in revision entry."""
from pathlib import Path
import json
import posixpath
import re
import unittest
from test_site_navigation import Tags, course

ROOT = Path(__file__).resolve().parents[1]
HUB = 'courses/gcse-computer-science/index.html'


class HomepageTests(unittest.TestCase):
    def test_marketing_home_has_no_learning_menu_or_lesson_content(self):
        html = course.outputs()['index.html']
        tags = Tags(html).tags
        self.assertFalse(any(tag in {'pre', 'code', 'iframe'} for tag, _ in tags))
        self.assertNotIn('problem-data', html)
        self.assertNotIn('site-sidebar', html)
        self.assertNotIn('Illustrative testimonials', html)
        self.assertNotIn('Example GCSE student', html)
        for section in ['about', 'how-it-helps', 'your-revision']:
            self.assertTrue(any(attrs.get('id') == section for _, attrs in tags))

    def test_all_revise_actions_enter_the_real_revision_area(self):
        pages = course.outputs()
        self.assertIn(HUB, pages)
        anchors = [attrs for tag, attrs in Tags(pages['index.html']).tags if tag == 'a']
        self.assertGreaterEqual(sum(attrs.get('href') == HUB for attrs in anchors), 4)
        self.assertIn('site-sidebar', pages[HUB])
        self.assertIn('Course overview', pages[HUB])

    def test_account_icon_opens_the_accessibly_named_sign_in_page(self):
        pages = course.outputs()
        tags = Tags(pages['index.html']).tags
        accounts = [attrs for tag, attrs in tags if tag == 'a' and attrs.get('class') == 'home-account']
        self.assertEqual(len(accounts), 1)
        self.assertEqual(accounts[0]['href'], 'login.html')
        self.assertEqual(accounts[0]['aria-label'], 'Sign in')
        self.assertIn('login.html', pages)

    def test_sign_in_has_no_named_credentials_and_stays_inert_without_its_controller(self):
        tags = Tags(course.outputs()['login.html']).tags
        forms = [a for t, a in tags if t == 'form']
        self.assertEqual({a['id'] for a in forms}, {'login-form', 'join-form', 'create-class', 'add-student',
                                                  'class-change', 'edit-student', 'delete-student'})
        self.assertTrue(all(a.get('method') == 'post' and 'action' not in a for a in forms))
        fields = [a for t, a in tags if t == 'input']
        by_id = {a['id']: a for a in fields}
        self.assertEqual(by_id['login-email']['type'], 'email')
        self.assertEqual(by_id['login-password']['type'], 'password')
        for key in ['first-name', 'surname', 'login-email', 'login-password', 'student-email', 'join-code', 'class-change-name']:
            self.assertIn('required', by_id[key])
        self.assertNotIn('required', by_id['class-code'])
        self.assertTrue(all('name' not in a for a in fields))
        self.assertTrue(any(t == 'fieldset' and 'disabled' in a for t, a in tags))
        self.assertTrue(any(t == 'script' and 'account.mjs' in a.get('src', '') and a['type'] == 'module' for t, a in tags))
        csp = next(a['content'] for t, a in tags if a.get('http-equiv') == 'Content-Security-Policy')
        self.assertIn("form-action 'none'", csp)
        self.assertIn('connect-src https://api.csrevision.org.uk;', csp)

    def test_sign_in_failure_and_revision_exit_are_accessible(self):
        html = course.outputs()['login.html']
        tags = Tags(html).tags
        message = next(a for t, a in tags if a.get('id') == 'login-error')
        self.assertEqual(message['role'], 'alert')
        self.assertEqual(message['tabindex'], '-1')
        self.assertIn('hidden', message)
        self.assertTrue(any(a.get('id') == 'account-notice' and a.get('role') == 'status' for t, a in tags))
        self.assertNotIn('Continue without signing in', html)
        onward = [a for t, a in tags if t == 'a' and a.get('href') == HUB]
        self.assertTrue(onward and all('hidden' in a for a in onward))
        self.assertFalse(any(t in {'iframe', 'pre', 'code'} for t, _ in tags))

    def test_signed_in_student_panel_does_not_display_the_email_address(self):
        html = course.outputs()['login.html']
        panel = html.split('<section id="account-panel"', 1)[1].split('</section>', 1)[0]
        self.assertIn('id="student-classes"', panel)
        self.assertNotIn('email', panel.lower())
        controller = (ROOT / 'assets/account.mjs').read_text(encoding='utf-8')
        show = controller.split('async function showAccount(user) {', 1)[1].split('\n}', 1)[0]
        self.assertIn('form.reset()', show)
        self.assertIn('user.firstName', show)
        self.assertIn('user.surname', show)
        self.assertNotIn('email', show.lower())
        self.assertNotIn('account-email', controller)

    def test_teacher_dashboard_and_home_account_navigation(self):
        pages = course.outputs()
        self.assertIn('home-account.mjs', pages['index.html'])
        account = pages['login.html']
        self.assertNotIn('Account reference', account)
        self.assertNotIn('Start revising', account)
        tags = Tags(account).tags
        self.assertEqual([a['data-view'] for t, a in tags if t == 'button' and 'data-view' in a],
                         ['dashboard', 'messages', 'classes', 'students'])
        self.assertIn('hidden', next(a for _, a in tags if a.get('id') == 'teacher-panel'))
        # The shared account control inserts the only bell after teacher sign-in.
        self.assertNotIn('id="message-bell"', account)
        for name in ['teacher-menu', 'messages-view', 'submissions', 'class-cards', 'class-picker', 'class-members']:
            self.assertEqual(sum(a.get('id') == name for _, a in tags), 1)

    def test_account_pages_preload_their_actual_module_dependencies(self):
        pages = course.outputs()
        for page in ('index.html', 'login.html'):
            with self.subTest(page=page):
                tags = Tags(pages[page]).tags
                pending = [a['src'] for tag, a in tags if tag == 'script' and a.get('type') == 'module']
                preloads = [a['href'] for tag, a in tags if tag == 'link' and a.get('rel') == 'modulepreload']
                dependencies = set()
                while pending:
                    path = pending.pop().split('?')[0]
                    code = (ROOT / path).read_text(encoding='utf-8')
                    for module in re.findall(r"from ['\"]\./([^'\"]+)['\"]", code):
                        url = posixpath.join(posixpath.dirname(path), module)
                        if url not in dependencies:
                            dependencies.add(url)
                            pending.append(url)
                self.assertTrue(any('account-menu.mjs' in url for url in dependencies))
                self.assertCountEqual(preloads, dependencies)

    def test_revision_area_reaches_every_existing_topic_and_tutorial(self):
        tags = Tags(course.outputs()[HUB]).tags
        links = {posixpath.normpath(posixpath.join(posixpath.dirname(HUB), attrs['href']))
                 for tag, attrs in tags if tag == 'a' and 'href' in attrs}
        catalogue = json.loads((ROOT / 'data/gcse-course.json').read_text(encoding='utf-8'))
        topics = {'courses/gcse-computer-science/' + topic['file'] for unit in catalogue['units'] for topic in unit['topics']}
        self.assertEqual(len(topics), 60)
        self.assertTrue(topics.issubset(links))
        self.assertIn('courses/gcse-computer-science/tutorials/programming-problems.html', links)
        self.assertTrue(all(path in links for _, _, path, _ in course.CONCEPTS))


if __name__ == '__main__':
    unittest.main()
