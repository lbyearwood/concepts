"""Generate static GCSE topic pages and the shared sidebar from public metadata."""
import argparse
import json
import posixpath
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOGUE = ROOT / "data/gcse-course.json"
COURSE = "courses/gcse-computer-science"
EXISTING_TOPIC = f"{COURSE}/1-1-variables-constants-data-types-casting.html"
PROGRAMMING_PROBLEMS = f"{COURSE}/tutorials/programming-problems.html"
COURSE_OVERVIEW = f"{COURSE}/index.html"
HOME_TEMPLATE = ROOT / 'scripts/templates/homepage.html'
LOGIN_TEMPLATE = ROOT / 'scripts/templates/login.html'
CONCEPTS = [
    ("memory", "Memory Management", "concepts/memory-management/virtual-memory.html", "Virtual Memory"),
    ("scheduling", "Process Scheduling", "concepts/process-scheduling/round-robin.html", "Round Robin Scheduling"),
    ("algorithms", "Algorithms", "concepts/algorithms/linear-search.html", "Linear Search"),
]


def relative(target, current):
    return posixpath.relpath(target, posixpath.dirname(current) or ".")


def link(target, label, current, class_name=None):
    css = f' class="{class_name}"' if class_name else ""
    active = ' aria-current="page"' if target == current else ""
    return f'<a{css} href="{escape(relative(target, current))}"{active}>{escape(label)}</a>'


def sidebar(units, current):
    home = current == "index.html"
    is_course = current.startswith(COURSE + "/")
    brand = relative("assets/csrevision-logo.png", current)
    lines = [
        '  <aside class="site-sidebar" aria-label="Site navigation">',
        '    <header class="site-mobile-header">',
        f'      <a class="mobile-brand" href="{relative("index.html", current)}" aria-label="CSRevision home"><img src="{brand}" alt="CSR — csrevision" width="545" height="325"></a>',
        '      <button class="sidebar-toggle" type="button" aria-expanded="false" aria-controls="site-navigation"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2.5" stroke-linecap="square"/></svg><span>Menu</span></button>',
        '    </header>',
        '    <button class="sidebar-backdrop" type="button" aria-label="Close menu" tabindex="-1" hidden></button>',
        '    <div class="sidebar-panel" id="site-navigation" aria-label="Site navigation">',
        '      <div class="sidebar-panel-heading"><strong>Menu</strong><button class="sidebar-close" type="button">Close<svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19" stroke="currentColor" stroke-width="2.5"/></svg></button></div>',
        f'    <a class="sidebar-brand" href="{relative("index.html", current)}" aria-label="CSRevision home"><img class="sidebar-logo" src="{brand}" alt="CSR — csrevision" width="545" height="325"></a>',
        '    <nav aria-label="Main navigation">',
        "      " + link("index.html", "Home", current, "sidebar-home"),
        '      <details class="sidebar-section"' + (" open" if home or is_course else "") + ">",
        "        <summary>Courses</summary>",
        '        <div class="sidebar-section-content">',
        '          <details class="sidebar-course" open>',
        "            <summary>GCSE Computer Science</summary>",
        '            <div class="sidebar-units">',
        '              <div class="sidebar-overview">' + link(COURSE_OVERVIEW, 'Course overview', current) + '</div>',
    ]
    for unit in units:
        active = any(f'{COURSE}/{topic["file"]}' == current for topic in unit["topics"])
        lines += [
            '              <details class="sidebar-unit"' + (" open" if active else "") + ">",
            f'                <summary>{escape(unit["title"])}</summary>',
            '                <ul class="sidebar-concepts">',
        ]
        for topic in unit["topics"]:
            lines.append("                  <li>" + link(f'{COURSE}/{topic["file"]}', topic["title"], current) + "</li>")
        lines += ["                </ul>", "              </details>"]
    lines += [
        '              <details class="sidebar-unit sidebar-tutorials"' + (" open" if current.startswith(COURSE + "/tutorials/") else "") + ">",
        "                <summary>Tutorials</summary>",
        '                <ul class="sidebar-concepts"><li>' + link(PROGRAMMING_PROBLEMS, "Programming Problems", current) + "</li></ul>",
        "              </details>",
        "            </div>",
        "          </details>",
        "        </div>",
        "      </details>",
        '      <details class="sidebar-section"' + (" open" if home or not is_course else "") + ">",
        "        <summary>Concepts</summary>",
        '        <div class="sidebar-section-content">',
    ]
    for key, category, path, label in CONCEPTS:
        lines += [
            f'          <details class="sidebar-category sidebar-category-{key}"' + (" open" if path == current else "") + ">",
            f"            <summary>{category}</summary>",
            '            <ul class="sidebar-concepts"><li>' + link(path, label, current) + "</li></ul>",
            "          </details>",
        ]
    lines += ["        </div>", "      </details>", "    </nav>", "    </div>", "  </aside>"]
    return "\n".join(lines)


def selfhosted_player(output):
    return f'''<div class="selfhosted-viewer" data-manifest="../../{escape(output)}/manifest.json">
      <div class="selfhosted-slide-stage" aria-label="Lesson slide">
        <img class="selfhosted-slide-image" alt="" hidden>
        <p class="selfhosted-slide-status" role="status">Loading slides from CSRevision…</p>
      </div>
      <div class="selfhosted-slide-controls">
        <button class="slide-btn selfhosted-slide-previous" type="button" disabled>← Back</button>
        <strong class="selfhosted-slide-counter" aria-live="polite">Loading…</strong>
        <button class="slide-btn selfhosted-slide-next" type="button" disabled>Next →</button>
        <button class="slide-btn secondary selfhosted-slide-fullscreen" type="button">Fullscreen</button>
      </div>
    </div>'''


def native_player(title, source):
    """Use the verified school file's live preview without changing its access."""
    return f'''<div class="lesson-player"><iframe title="{escape(title)} lesson" allowfullscreen referrerpolicy="no-referrer"></iframe></div>
    <p class="lesson-access">Use your school Google account if asked to sign in. <a class="lesson-open-link" href="{escape(source, quote=True)}" target="_blank" rel="noopener noreferrer">Open in Google Slides ↗</a></p>'''


def lesson_dialog(number, title, source, deck=None):
    player = selfhosted_player(deck["output"]) if deck else native_player(title, source)
    return f'''<dialog class="lesson-modal" id="lesson-modal" aria-labelledby="lesson-title">
    <div class="lesson-fullscreen-container">
      <div class="lesson-modal-heading"><h2 id="lesson-title">{escape(number)} Lesson</h2><button class="lesson-fullscreen" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg><span>Full screen</span></button><button class="modal-close" type="button">Close</button></div>
      {player}
      <p class="lesson-fullscreen-status" role="status" hidden></p>
    </div>
  </dialog>'''


def new_topic(unit, topic, deck=None):
    title = escape(topic["title"])
    source = topic.get("lessonSrc")
    source_attr = f' data-lesson-src="{escape(source, quote=True)}"' if source else ""
    lesson_script = "selfhosted-lesson.js?v=2" if deck else "course-lesson.js?v=6"
    lesson_css = '\n  <link rel="stylesheet" href="../../assets/selfhosted-slides.css?v=2">' if deck else ""
    if deck:
        source_attr = ""
    return f'''<!DOCTYPE html>
<html lang="en-GB">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="GCSE Computer Science lesson {title}.">
  <title>{title} | CSRevision</title>
  <link rel="stylesheet" href="../../assets/sidebar.css?v=units-1">
  <link rel="stylesheet" href="../../assets/colour-block.css?v=2">
  <link rel="stylesheet" href="../../assets/concept-viewport.css?v=1">
  <link rel="stylesheet" href="../../assets/course-topic.css?v=6">{lesson_css}
  <script src="../../assets/concept-viewport.js?v=1" defer></script>
  <script src="../../assets/{lesson_script}" defer></script>
</head>
<body class="has-sidebar theme-colour-block concept-demo course-topic-page">
  <a class="skip-link" href="#main-content">Skip to content</a>
  <aside class="site-sidebar" aria-label="Site navigation"></aside>
  <div class="concept-viewport"><div class="app">
    <div class="title-row">
      <p class="eyebrow">Courses / GCSE Computer Science / {escape(unit["title"])}</p>
      <h1>{title}</h1>
    </div>
    <main id="main-content" class="topic-overview" tabindex="-1">
      <section class="topic-introduction" aria-labelledby="topic-introduction-title">
        <h2 id="topic-introduction-title">{escape(unit["title"])}</h2>
        <p>GCSE Computer Science</p>
      </section>
      <div class="topic-points" role="group" aria-label="Lesson resources">
        <button class="topic-point lesson-launch" type="button"{source_attr} aria-label="Open lesson slides" aria-haspopup="dialog" aria-controls="lesson-modal" disabled><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M3 4h26v18H3zM16 22v6M9 29l7-3 7 3" stroke="currentColor" stroke-width="2.5"/><path d="m13 9 8 4-8 4z" fill="currentColor"/></svg><span>Slides</span></button>
        <button class="topic-point" type="button" aria-label="Resource 2" disabled></button>
        <button class="topic-point" type="button" aria-label="Resource 3" disabled></button>
      </div>
    </main>
  </div></div>
  {lesson_dialog(topic["title"].split(" ", 1)[0], topic["title"], source, deck)}
</body>
</html>
'''


def activity_menu_page(html, games=None):
    """Preserve school slides and enable only the configured activity pilots."""
    if games is None:
        games = 'class="shoot-launch ' in html or 'class="match-launch ' in html
    icons = {
        "slides": '<path d="M3 4h26v18H3zM16 22v6M9 29l7-3 7 3"/><path d="m13 9 8 4-8 4z" fill="currentColor" stroke="none"/>',
        "crossword": '<path d="M4 4h24v24H4zM4 12h24M4 20h24M12 4v24M20 4v24"/><path d="M4 4h8v8H4zM20 12h8v8h-8zM12 20h8v8h-8z" fill="currentColor"/>',
        "test": '<path d="M11 5H6v24h20V5h-5M11 3h10v5H11zM11 14h10M11 19h10M11 24h6"/>',
        "match": '<path d="M4 9h14v20H4zM14 3h14v20h-6"/><path d="M8 16h6m-3-3v6M19 9h5m-5 4h5m-5 4h5"/>',
        "wordsearch": '<rect x="3" y="3" width="24" height="24" rx="1"/><path d="M8 8h2m4 0h2m4 0h2M8 14h2m-2 6h2"/><circle cx="19" cy="19" r="6" fill="none"/><path d="m23.5 23.5 6 6"/>',
        "target": '<circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="6"/><path d="M16 1v6m0 18v6M1 16h6m18 0h6"/><circle cx="16" cy="16" r="1" fill="currentColor"/>',
        "quiz": '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="16" r="3"/><circle cx="6" cy="25" r="3"/><path d="M14 7h14M14 16h5M14 25h14m-6-10 2 2 5-6"/>',
    }
    source = re.search(r' data-lesson-src="[^"]+"', html)
    if not source and 'class="selfhosted-viewer"' not in html:
        raise ValueError("Activity menu requires a working lesson source.")
    source_attr = source.group(0) if source else ""
    cards = []
    activities = [
        ("slides", "Slides", "Review the lesson.", "yellow"),
        ("quiz", "Quiz", "Try 10 mixed questions." if games else "Choose the correct answer.", "lime"),
        ("test", "Test", "Written questions set by your teacher." if games else "Check what you’ve learnt.", "teal"),
        ("crossword", "Crossword", "Solve clues to find the keywords.", "blue"),
        ("match", "Mix and Match", "Flip cards to match keywords to definitions.", "orange"),
        ("target", "Shoot the answer", "Shoot the bird carrying the correct answer." if games else "Hit the target with the correct answer.", "pink"),
        ("wordsearch", "Wordsearch", "Read the description and find the keyword.", "sky"),
    ]
    for icon, title, description, colour in activities:
        live = icon == "slides" or (games and icon in ("quiz", "test", "crossword", "match", "target", "wordsearch"))
        attributes = (f' class="topic-point lesson-launch activity-card activity-{colour}"{source_attr}'
                      ' aria-label="Open lesson slides" aria-haspopup="dialog" aria-controls="lesson-modal"'
                      if live else f' class="activity-card activity-{colour}" disabled')
        if games and icon == "test":
            attributes = (' class="test-launch activity-card activity-teal" aria-label="Test"'
                          ' aria-haspopup="dialog" aria-controls="written-test"')
        if games and icon == "quiz":
            attributes = (' class="quiz-launch activity-card activity-lime" aria-label="Quiz"'
                          ' aria-haspopup="dialog" aria-controls="quiz-game"')
        if games and icon == "wordsearch":
            attributes = (' class="wordsearch-launch activity-card activity-sky" aria-label="Wordsearch"'
                          ' aria-haspopup="dialog" aria-controls="wordsearch-game"')
        if games and icon == "crossword":
            attributes = (' class="crossword-launch activity-card activity-blue" aria-label="Crossword"'
                          ' aria-haspopup="dialog" aria-controls="crossword-game"')
        if games and icon == "match":
            attributes = (' class="match-launch activity-card activity-orange" aria-label="Mix and Match"'
                          ' aria-haspopup="dialog" aria-controls="match-game"')
        if games and icon == "target":
            attributes = (' class="shoot-launch activity-card activity-pink" aria-label="Shoot the answer"'
                          ' aria-haspopup="dialog" aria-controls="shoot-game"')
        badge = '<span class="activity-ready" aria-hidden="true">Open <span>↗</span></span>' if live else '<span class="activity-soon">Coming soon</span>'
        cards.append(f'''        <button{attributes} type="button">
          <span class="activity-card-top"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">{icons[icon]}</svg>{badge}</span>
          <span class="activity-card-title">{title}</span>
          <span class="activity-card-description">{description}</span>
        </button>''')
    main = '''    <main id="main-content" class="topic-overview" tabindex="-1">
      <h2 class="activity-section-title">Lesson &amp; activities</h2>
      <div class="activity-grid" role="group" aria-label="Lesson and comprehension activities">
''' + '\n'.join(cards) + '''
      </div>
    </main>'''
    html, count = re.subn(r'    <main id="main-content".*?</main>', lambda _: main, html, count=1, flags=re.S)
    if count != 1:
        raise ValueError("Expected one main area for topic activities.")
    html = html.replace('<div class="concept-viewport"><div class="app">',
                        '<div class="concept-viewport"><div class="topic-content">', 1)
    if 'class="keywords-button"' in html:
        html = html.replace('concept-viewport.js?v=1', 'concept-viewport.js?v=2')
    else:
        html = html.replace('  <script src="../../assets/concept-viewport.js?v=1" defer></script>\n', '', 1)
    if games:
        html = re.sub(r'assets/routes\.js\?v=\d+', 'assets/routes.js?v=7', html)
        if 'assets/game-celebration.css' not in html:
            html = html.replace('</head>', '  <link rel="stylesheet" href="../../assets/game-celebration.css?v=1">\n</head>', 1)
        if 'assets/shoot-game.mjs' not in html:
            html = html.replace('</head>', '''  <link rel="stylesheet" href="../../assets/shoot-game.css?v=4">
  <script defer src="../../assets/tutorial-typing-sound.js?v=7"></script>
  <script type="module" src="../../assets/shoot-game.mjs?v=5"></script>
</head>''', 1)
        html = re.sub(r'(assets/shoot-game\.css)\?v=\d+', r'\1?v=4', html)
        html = re.sub(r'(assets/shoot-game\.mjs)\?v=\d+', r'\1?v=5', html)
        html = re.sub(r'(assets/tutorial-typing-sound\.js)\?v=\d+', r'\1?v=7', html)
        if 'id="shoot-game"' not in html:
            html = html.replace('</body>', '  <dialog id="shoot-game" aria-labelledby="shoot-title"></dialog>\n</body>', 1)
        if 'assets/match-game.mjs' not in html:
            html = html.replace('</head>', '''  <link rel="stylesheet" href="../../assets/match-game.css?v=1">
  <script type="module" src="../../assets/match-game.mjs?v=2"></script>
</head>''', 1)
        html = re.sub(r'(assets/match-game\.mjs)\?v=\d+', r'\1?v=2', html)
        if 'id="match-game"' not in html:
            html = html.replace('</body>', '  <dialog id="match-game" aria-labelledby="match-title"></dialog>\n</body>', 1)
        if 'assets/written-test.mjs' not in html:
            html = html.replace('</head>', '''  <link rel="stylesheet" href="../../assets/written-test.css?v=1">
  <script type="module" src="../../assets/written-test.mjs?v=1"></script>
</head>''', 1)
        html = re.sub(r'(assets/written-test\.(?:css|mjs))\?v=\d+', r'\1?v=4', html)
        if 'id="written-test"' not in html:
            html = html.replace('</body>', '  <dialog id="written-test" aria-labelledby="wt-title"></dialog>\n</body>', 1)
        if 'assets/quiz-game.mjs' not in html:
            html = html.replace('</head>', '''  <link rel="stylesheet" href="../../assets/quiz-game.css?v=1">
  <script type="module" src="../../assets/quiz-game.mjs?v=1"></script>
</head>''', 1)
        if 'id="quiz-game"' not in html:
            html = html.replace('</body>', '  <dialog id="quiz-game" aria-labelledby="quiz-title"></dialog>\n</body>', 1)
        if 'assets/wordsearch-game.mjs' not in html:
            html = html.replace('</head>', '''  <link rel="stylesheet" href="../../assets/wordsearch-game.css?v=1">
  <script type="module" src="../../assets/wordsearch-game.mjs?v=1"></script>
</head>''', 1)
        if 'id="wordsearch-game"' not in html:
            html = html.replace('</body>', '  <dialog id="wordsearch-game" aria-labelledby="wordsearch-title"></dialog>\n</body>', 1)
        if 'assets/crossword-game.mjs' not in html:
            html = html.replace('</head>', '''  <link rel="stylesheet" href="../../assets/crossword-game.css?v=3">
  <script type="module" src="../../assets/crossword-game.mjs?v=3"></script>
</head>''', 1)
        html = re.sub(r'(assets/crossword-game\.(?:css|mjs))\?v=\d+', r'\1?v=3', html)
        if 'id="crossword-game"' not in html:
            html = html.replace('</body>', '  <dialog id="crossword-game" aria-labelledby="crossword-title"></dialog>\n</body>', 1)
    stylesheet = 'topic-activities.css?v=4'
    if 'topic-activities.css' in html:
        html = re.sub(r'topic-activities\.css\?v=\d+', stylesheet, html)
    else:
        html = html.replace('</head>', f'  <link rel="stylesheet" href="../../assets/{stylesheet}">\n</head>', 1)
    return html


def course_overview(units):
    groups = []
    for index, unit in enumerate(units, 1):
        topics = '\n'.join('          <li>' + link(f'{COURSE}/{topic["file"]}', topic['title'], COURSE_OVERVIEW) + '</li>' for topic in unit['topics'])
        groups.append(f'''      <details class="hub-unit" id="unit-{index}">
        <summary>{escape(unit['title'])}<span class="hub-topic-count">{len(unit['topics'])} topics</span></summary>
        <ol>
{topics}
        </ol>
      </details>''')
    concepts = '\n'.join(f'      <a href="{relative(path, COURSE_OVERVIEW)}"><strong>{escape(label)}</strong><span>{escape(category)}</span></a>' for _, category, path, label in CONCEPTS)
    return f'''<!DOCTYPE html>
<html lang="en-GB">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Choose a GCSE Computer Science topic, follow a programming tutorial or explore an interactive concept.">
  <title>Start revising | CSRevision</title>
  <link rel="stylesheet" href="../../assets/sidebar.css?v=responsive-2">
  <link rel="stylesheet" href="../../assets/colour-block.css?v=2">
  <link rel="stylesheet" href="../../assets/course-hub.css?v=1">
</head>
<body class="has-sidebar theme-colour-block resource-hub-page">
  <a class="skip-link" href="#main-content">Skip to content</a>
  <aside class="site-sidebar" aria-label="Site navigation"></aside>
  <main class="course-hub" id="main-content" tabindex="-1">
    <p class="eyebrow">GCSE Computer Science</p>
    <h1>Start revising</h1>
    <p class="hub-intro">Choose a topic, follow a programming tutorial or explore an interactive concept.</p>
    <a class="hub-tutorial" href="tutorials/programming-problems.html"><h2>Programming problems</h2><p>Build your skills with guided Python and SQL tutorials, practice problems and questions to check your understanding.</p></a>
    <h2 class="hub-section-title">Choose a topic</h2>
    <div class="hub-units">
{chr(10).join(groups)}
    </div>
    <h2 class="hub-section-title">Explore a concept</h2>
    <div class="hub-concepts">
{concepts}
    </div>
  </main>
</body>
</html>
'''


def add_revision_account(html, path):
    """Keep the account control outside the scrolling sidebar and fitted canvas."""
    login = relative("login.html", path)
    assets = relative("assets", path)
    control = (
        f'  <div class="revision-account"><a class="home-account" href="{login}" '
        f'aria-label="Sign in" title="Sign in"><img src="{assets}/icons/person-circle.svg" '
        'width="34" height="34" alt=""></a></div>'
    )
    if 'class="revision-account"' in html:
        html = re.sub(r'  <div class="revision-account">.*?</div>', lambda _: control, html, count=1)
    else:
        html = html.replace('  <aside class="site-sidebar"', control + '\n  <aside class="site-sidebar"', 1)
    if 'account-menu.css' not in html:
        html = html.replace('</head>', (
            f'  <link rel="stylesheet" href="{assets}/account-menu.css?v=1">\n'
            f'  <script type="module" src="{assets}/home-account.mjs?v=5"></script>\n</head>'
        ), 1)
    if 'assets/routes.js' not in html:
        html = html.replace('<title>', f'<script src="{assets}/routes.js?v=1"></script>\n  <title>', 1)
    return re.sub(r'home-account\.mjs\?v=\d+', 'home-account.mjs?v=5', html)


def outputs():
    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    units = catalogue["units"]
    sync = json.loads((ROOT / "data/slide-sync.json").read_text(encoding="utf-8"))
    decks = {}
    for deck in sync["decks"]:
        if (deck.get("approvedStudent") is not True or
                not re.fullmatch(r"assets/slide-decks/[a-z0-9-]+", deck.get("output", ""))):
            raise ValueError("Expected an explicitly approved, safe self-hosted deck.")
        if deck["key"] in decks:
            raise ValueError("Duplicate slide deck key.")
        decks[deck["key"]] = deck
    pages = {}
    paths = set()
    for unit in units:
        for topic in unit["topics"]:
            path = f'{COURSE}/{topic["file"]}'
            if path in paths or Path(topic["file"]).name != topic["file"] or not path.endswith(".html"):
                raise ValueError(f"Invalid or duplicate topic path: {path}")
            paths.add(path)
            source = topic.get("lessonSrc")
            if not source or not re.fullmatch(r"https://docs\.google\.com/presentation/d/[\w-]{20,}/preview", source):
                raise ValueError(f"Expected a verified school-owned Slides preview URL: {path}")
            if path != EXISTING_TOPIC:
                deck = decks.get("gcse-" + topic["title"].split(" ", 1)[0].replace(".", "-"))
                pages[path] = new_topic(unit, topic, deck)
    # Existing teaching content stays intact; only its shared navigation is regenerated.
    for path in [EXISTING_TOPIC, PROGRAMMING_PROBLEMS] + [item[2] for item in CONCEPTS]:
        pages[path] = (ROOT / path).read_text(encoding="utf-8")
    pages['index.html'] = HOME_TEMPLATE.read_text(encoding='utf-8')
    pages['login.html'] = LOGIN_TEMPLATE.read_text(encoding='utf-8')
    pages[COURSE_OVERVIEW] = course_overview(units)
    existing = next(topic for unit in units for topic in unit["topics"]
                    if f'{COURSE}/{topic["file"]}' == EXISTING_TOPIC)
    source = existing.get("lessonSrc")
    source_attr = f' data-lesson-src="{escape(source, quote=True)}"' if source else ""
    html = pages[EXISTING_TOPIC]
    html, count = re.subn(
        r'(<button class="topic-point lesson-launch(?: [^"]+)?"[^>]*)(>)',
        lambda match: re.sub(r' data-lesson-src="[^"]*"', '', match[1]) + source_attr + match[2],
        html, count=1)
    if count != 1:
        raise ValueError("Expected one lesson launch button in existing 1.1 content.")
    html, count = re.subn(
        r'<dialog class="lesson-modal"[^>]*>.*?</dialog>',
        lambda match: lesson_dialog(existing['title'].split(" ", 1)[0], existing['title'], source),
        html, count=1, flags=re.S)
    if count != 1:
        raise ValueError("Expected one lesson dialog in existing 1.1 content.")
    html = re.sub(r'\n  <link rel="stylesheet" href="[^\"]*selfhosted-slides\.css[^\"]*">', '', html)
    html = re.sub(r'(src="[^"]*/assets/)(?:selfhosted-lesson|course-lesson)\.js\?v=\d+', r'\1course-lesson.js?v=6', html)
    pages[EXISTING_TOPIC] = html
    for path in paths:
        pages[path] = activity_menu_page(pages[path], games=path == EXISTING_TOPIC)
    for path, html in pages.items():
        if path in {'index.html', 'login.html'}:
            continue
        html, count = re.subn(r'  <aside class="site-sidebar".*?</aside>', lambda _: sidebar(units, path), html, count=1, flags=re.S)
        if count != 1:
            raise ValueError(f"Expected exactly one sidebar in {path}")
        html = re.sub(r'sidebar\.css\?v=[\w-]+', "sidebar.css?v=responsive-2", html)
        html = re.sub(r'concept-viewport\.css\?v=\d+', "concept-viewport.css?v=2", html)
        if 'site-navigation.js' not in html:
            script = f'  <script src="{relative("assets/site-navigation.js", path)}?v=1" defer></script>\n'
            html = html.replace('</head>', script + '</head>', 1)
        html = re.sub(r'course-topic\.css\?v=\d+', "course-topic.css?v=7", html)
        pages[path] = add_revision_account(html, path)
    return pages


# All account entries share one template and the same cookie and role checks.
ACCOUNT_ENTRIES = {
    'register.html': 'Create account', 'account.html': 'My account', 'dashboard.html': 'Dashboard',
    'classes.html': 'Manage classes', 'students.html': 'Manage students', 'messages.html': 'Messages'
}


def site_files():
    pages = outputs()
    for path, title in ACCOUNT_ENTRIES.items():
        pages[path] = pages['login.html'].replace('<title>Sign in |', f'<title>{title} |').replace(
            ' aria-current="page"><img src="assets/icons/person-circle.svg"', '><img src="assets/icons/person-circle.svg"')
    # Diagnostics accept only catalogue paths and safe identifiers, never arbitrary browser URLs.
    read = lambda name: json.loads((ROOT / 'data' / name).read_text(encoding='utf-8'))
    units = read('gcse-course.json')['units']
    exams = read('programming-problems.json')
    levels = {'level1': 'easy', 'level2': 'medium', 'level3': 'hard', 'exam': 'exam'}
    problems = exams['problems'] + read('practice-problems.json')['problems']
    routes = {
        'pages': sorted('/' + path for path in [*pages, 'results.html', 'markbook.html', 'history.html', '404.html',
                                                   'forgot-password.html', 'reset-password.html',
                                                   'verify-email.html', 'resend-verification.html']),
        'lessons': sorted('/' + path for path, html in pages.items() if 'class="lesson-modal"' in html),
        'shoot': ['/' + EXISTING_TOPIC],
        'match': ['/' + EXISTING_TOPIC],
        'crossword': ['/' + EXISTING_TOPIC],
        'wordsearch': ['/' + EXISTING_TOPIC],
        'test': ['/' + EXISTING_TOPIC],
        'quiz': ['/' + EXISTING_TOPIC],
        'keywords': sorted('/' + path for path, html in pages.items() if 'class="keywords-button"' in html),
        'units': [len(unit['topics']) for unit in units],
        'programming': '/' + PROGRAMMING_PROBLEMS,
        'exam': [cat['id'] for cat in exams['categories']],
        'practice': [cat['id'] for cat in exams['practiceCategories']],
        'problems': {p['id']: levels[p.get('collection', 'exam')] + '/' + p['category'] for p in problems}
    }
    pages['backend/routes.generated.mjs'] = (
        '// Generated by scripts/build-course.py from published routes and catalogue IDs.\n'
        'export const catalogue = ' + json.dumps(routes, indent=2) + ';\n')
    return pages


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Fail if generated pages need updating.")
    args = parser.parse_args()
    changed = []
    for relative_path, content in site_files().items():
        path = ROOT / relative_path
        if path.exists() and path.read_text(encoding="utf-8") == content:
            continue
        changed.append(relative_path)
        if not args.check:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8", newline="\n")
    if args.check and changed:
        raise SystemExit("Regenerate with python scripts/build-course.py: " + ", ".join(changed))
    print(f'{"Checked" if args.check else "Generated"} 60 topic pages, tutorials and shared navigation; {len(changed)} changed.')


if __name__ == "__main__":
    main()

