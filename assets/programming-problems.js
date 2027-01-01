(() => {
  'use strict';
  const problemCollection = problem => problem.collection || 'exam';
  function collectionProblems(data, collection, category) {
    return [...data.problems, ...(data.practiceProblems || [])].filter(problem => problemCollection(problem) === collection && problem.category === category);
  }
  function createTutorialCopyGuard(dialog) {
    const owner = dialog.ownerDocument;
    const notice = dialog.querySelector('.tutorial-copy-notice');
    const nonTextInputs = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
    function editable(target) {
      const element = target?.nodeType === 3 ? target.parentElement : target;
      const field = element?.closest?.('input, textarea, select, [contenteditable]');
      if (!field || !dialog.contains(field)) return false;
      if (field.tagName === 'INPUT') return !nonTextInputs.has(field.type);
      return field.tagName === 'TEXTAREA' || field.tagName === 'SELECT' || field.isContentEditable;
    }
    function protect(event, useFocus) {
      const target = dialog.contains(event.target) ? event.target : useFocus ? owner.activeElement : null;
      if (!dialog.open || !target || !dialog.contains(target) || editable(target)) return;
      event.preventDefault();
      if (notice && !['selectstart', 'dragstart'].includes(event.type)) {
        notice.textContent = 'Copying tutorial text and code is disabled. Type the code into your own editor.';
      }
    }
    const clipboard = event => protect(event, true);
    const selection = event => protect(event, false);
    const keydown = event => {
      const key = event.key.toLowerCase();
      if (!event.altKey && !event.shiftKey &&
          (((event.ctrlKey || event.metaKey) && ['a', 'c', 'x'].includes(key)) || (event.ctrlKey && key === 'insert'))) {
        protect(event, true);
      }
    };
    const clearNotice = () => { if (notice) notice.textContent = ''; };
    dialog.classList.add('tutorial-copy-protected');
    owner.addEventListener('copy', clipboard, true);
    owner.addEventListener('cut', clipboard, true);
    owner.addEventListener('keydown', keydown, true);
    for (const type of ['contextmenu', 'selectstart', 'dragstart']) dialog.addEventListener(type, selection);
    dialog.addEventListener('close', clearNotice);
    return () => {
      owner.removeEventListener('copy', clipboard, true);
      owner.removeEventListener('cut', clipboard, true);
      owner.removeEventListener('keydown', keydown, true);
      for (const type of ['contextmenu', 'selectstart', 'dragstart']) dialog.removeEventListener(type, selection);
      dialog.removeEventListener('close', clearNotice);
      dialog.classList.remove('tutorial-copy-protected');
      clearNotice();
    };
  }
  function createDismissalGuard(dialog, isProtected) {
    function requestClose(reason) {
      if (isProtected() && reason !== 'close-button') return false;
      dialog.close(); return true;
    }
    dialog.addEventListener('cancel', event => { if (isProtected()) event.preventDefault(); });
    dialog.addEventListener('click', event => {
      const rect = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) requestClose('outside');
    });
    return requestClose;
  }
  function createProblemSession(problems) {
    const positions = new Map();
    return {
      save(id, position) { positions.set(id, { ...position }); },
      get(id) { const position = positions.get(id); return position ? { ...position } : null; },
      clear() { positions.clear(); },
      neighbour(id, direction) {
        if (direction !== -1 && direction !== 1) return null;
        const problem = problems.find(item => item.id === id);
        if (!problem) return null;
        const group = problems.filter(item => item.category === problem.category && problemCollection(item) === problemCollection(problem));
        return group[group.findIndex(item => item.id === id) + direction] || null;
      }
    };
  }
  function findPositionFrame(frames, lines, position, stepForFrame) {
    if (position.checkpoint) {
      const checkpoint = frames.findIndex(frame => frame.checkpoint === position.checkpoint);
      if (checkpoint >= 0) return checkpoint;
    }
    const find = kind => frames.findIndex(frame => frame.line === position.line && frame.kind === kind && stepForFrame(frame, lines) === position.step);
    const exact = find(position.kind);
    return exact >= 0 ? exact : Math.max(0, find('explanation'));
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { createTutorialCopyGuard, createDismissalGuard, createProblemSession, findPositionFrame, collectionProblems }; return; }
  const dataNode = document.getElementById('problem-data');
  const dialog = document.getElementById('tutorial-modal');
  if (!dataNode || !dialog) return;
  createTutorialCopyGuard(dialog);
  const data = JSON.parse(dataNode.textContent);
  const allProblems = [...data.problems, ...(data.practiceProblems || [])];
  const categoryNames = new Map(data.categories.map(category => [category.id, category.title]));
  const practiceNames = new Map(data.practiceCategories.map(category => [category.id, category.title]));
  const practiceShortNames = new Map(data.practiceCategories.map(category => [category.id, category.shortTitle || category.title]));
  const collectionNames = {exam: 'Exam questions', level1: 'Easy', level2: 'Medium', level3: 'Hard'};
  const categoryLabel = problem => problemCollection(problem) === 'exam' ? categoryNames.get(problem.category) : collectionNames[problem.collection] + ' | ' + practiceNames.get(problem.category);
  const state = {collection: 'exam', category: 'traversal', practiceCategory: data.practiceCategories[0].id, problem: null, step: 0, line: 0, frame: 0, started: false};
  const session = createProblemSession(allProblems);
  const viewPages = new Map(), disclosureSync = new Map();
  let renderedView = null;
  const requestClose = createDismissalGuard(dialog, () => !!guides.problems[state.problem]);
  const list = document.querySelector('.problem-list');
  const categoryTabs = document.querySelector('.problem-categories');
  const categoryPicker = document.querySelector('.exam-category-picker');
  const categorySelect = document.getElementById('exam-category-select');
  const compactCategories = window.matchMedia('(max-width:600px), (max-height:560px)');
  const practiceTabs = document.querySelector('.practice-categories');
  const practicePicker = document.querySelector('.practice-category-picker');
  const practiceSelect = document.getElementById('practice-category-select');
  const categoryPanel = document.getElementById('category-panel');
  const content = dialog.querySelector('.tutorial-step-content');
  const body = dialog.querySelector('.tutorial-body');
  const help = dialog.querySelector('.tutorial-help');
  const footer = dialog.querySelector('.tutorial-footer');
  const question = dialog.querySelector('.tutorial-question');
  const guides = JSON.parse(document.getElementById('tutorial-guide-data').textContent);
  const soundToggle = dialog.querySelector('.typing-sound-toggle');
  const typingSound = window.CSRTutorialTypingSound.createTypingSound({
    baseUrl: new URL('../../../assets/tutorial-sounds/', window.location.href).href,
    createContext: () => { const Context = window.AudioContext || window.webkitAudioContext; return Context ? new Context() : null; },
    isVisible: () => !document.hidden && dialog.open && help.open && !!guides.problems[state.problem],
    onChange: status => {
      soundToggle.setAttribute('aria-pressed', String(status.enabled));
      soundToggle.setAttribute('aria-label', status.enabled ? 'Mute all sound effects' : 'Enable sound effects');
      soundToggle.title = status.unavailable ? 'Sound unavailable; click to retry' : status.enabled ? status.answerBuffersReady === 2 ? 'Typing and answer sounds on' : 'Sound on; recordings preparing' : 'All sound effects off';
      soundToggle.querySelector('.typing-sound-label').textContent = status.enabled ? 'Sound on' : 'Sound off';
      soundToggle.dataset.audioReady = String(status.ready);
      soundToggle.dataset.clicksPlayed = String(status.played);
      soundToggle.dataset.answersPlayed = String(status.answersPlayed);
      soundToggle.dataset.lastAnswer = status.lastAnswer;
      soundToggle.dataset.lastAnswerFile = status.lastAnswerFile;
      soundToggle.dataset.typingActive = String(status.typingActive);
      soundToggle.dataset.activeEffects = String(status.activeEffects);
      soundToggle.dataset.soundError = status.errorKind;
      if (!document.hidden && dialog.open && help.open && (status.errorKind || status.unavailable)) {
        window.CSRRoutes.failure('tutorial', 'TUTOR_AUDIO');
      }
      soundToggle.dataset.answerBuffersReady = String(status.answerBuffersReady);
      soundToggle.dataset.typingBufferReady = String(status.typingBufferReady);
      soundToggle.dataset.buffersReady = String(status.buffersReady);
      soundToggle.dataset.answerStartDelayMs = status.lastAnswerWaitMs === null ? '' : status.lastAnswerWaitMs.toFixed(1);
    }
  });
  const tutor = window.CSRTutorialTutor.createTutor(dialog.querySelector('.tutorial-tutor'), guides, {
    problems: allProblems,
    onAnswer: correct => { refreshCheckpointControls(); publish(true); void typingSound.answer(correct); }
  });
  const { renderPython, renderCode } = window.CSRTutorialCodeStyle;
  let codePager = null, examPager = null;
  new ResizeObserver(fitWorkspace).observe(body);
  const { lineCheckpoints, tutorialCodeLines, createTypewriter, walkthroughFrames, checkpointLimit, frameStep } = window.CSRCodeWalkthrough;
  const typewriter = createTypewriter();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const {renderDatabaseQuestion, createCompletion} = window.CSRTutorialPresentation;
  const completion = createCompletion({badge: dialog.querySelector('.tutorial-complete-status'),
    overlay: dialog.querySelector('.tutorial-confetti'), next: dialog.querySelector('.tutorial-next'),
    label: dialog.querySelector('[data-next-label]'), reducedMotion: () => reducedMotion.matches});
  const compactView = window.matchMedia('(max-width:600px), (max-height:500px)');
  const framesFor = problem => walkthroughFrames(problem, guides.problems[problem.id], compactView.matches);
  const isTypedTutorial = problem => !!guides.problems[problem.id];
  const limitFor = (problem, frames) => checkpointLimit(frames, id => tutor.isCorrect(problem.id, id));
  function canVisitFrame(target) {
    const problem = allProblems.find(item => item.id === state.problem);
    return target >= 0 && target <= limitFor(problem, framesFor(problem));
  }
  function refreshCheckpointControls() {
    const next = dialog.querySelector('.tutorial-next');
    next.removeAttribute('aria-describedby');
    const problem = allProblems.find(item => item.id === state.problem);
    if (!problem || !isTypedTutorial(problem)) return;
    const frames = framesFor(problem), lines = tutorialCodeLines(problem, guides.problems[problem.id]), limit = limitFor(problem, frames);
    next.disabled = state.frame >= limit;
    if (frames[state.frame].checkpoint) next.setAttribute('aria-describedby', 'tutor-check-instruction');
    dialog.querySelectorAll('[data-step]').forEach(button => {
      const target = frames.findIndex(frame => frameStep(frame, lines) === Number(button.dataset.step));
      button.disabled = target > limit;
      button.title = button.disabled ? 'Answer the earlier question correctly first.' : '';
    });
    refreshCompletion();
  }
  function refreshCompletion() {
    const problem = allProblems.find(item => item.id === state.problem);
    if (!problem || !guides.problems[problem.id]) return;
    const checks = guides.problems[problem.id].lines.flatMap(line => lineCheckpoints(line).map(item => item.question));
    completion.update({problemId: problem.id, atEnd: state.frame === framesFor(problem).length - 1,
      allCorrect: checks.every(question => tutor.isCorrect(problem.id, question.id)),
      visible: help.open && dialog.open && !document.hidden, count: checks.length});
  }
  const routes = window.CSRRoutes;
  const levels = { exam: 'exam', level1: 'easy', level2: 'medium', level3: 'hard' };
  const pageTitle = document.title;
  let restoring = false;
  let depth = 0;
  let leaving = false;
  function publish(replace = false) {
    if (restoring) return;
    const url = new URL(location.pathname, location.origin);
    const p = url.searchParams;
    p.set('level', levels[state.collection]);
    p.set('category', state.collection === 'exam' ? state.category : state.practiceCategory);
    const problem = allProblems.find(item => item.id === state.problem);
    document.title = problem ? problem.title + ' | CSRevision' : pageTitle;
    if (problem) {
      p.set('problem', problem.id);
      const kind = dialog.dataset.tutorialView;
      p.set('view', help.open ? (kind === 'question' ? 'check' : kind) : question.open ? 'question' : 'collapsed');
      if (help.open) {
        p.set('step', state.step + 1);
        p.set('line', state.line + 1);
        if (dialog.dataset.checkpoint) {
          const checks = lineCheckpoints(guides.problems[problem.id].lines[state.line]);
          p.set('check', 1 + checks.findIndex(item => item.question.id === dialog.dataset.checkpoint));
        }
      }
      if (depth !== null && !replace && url.href !== location.href) depth++;
    } else depth = 0;
    // The address contains only a position. A pasted URL can never grant a pass.
    // The current history entry alone can resume the same attempt on refresh.
    routes.write(url, replace, problem ? { depth, answers: tutor.snapshot() } : {});
  }

  function restoreRoute(url, initial = false) {
    restoring = true;
    const params = url.searchParams;
    const id = params.get('problem');
    const problem = allProblems.find(item => item.id === id);
    const level = Object.keys(levels).find(key => levels[key] === params.get('level'));
    state.collection = problem ? problemCollection(problem) : level || 'exam';
    const category = problem?.category || params.get('category');
    if (state.collection === 'exam') state.category = categoryNames.has(category) ? category : 'traversal';
    else state.practiceCategory = practiceNames.has(category) ? category : data.practiceCategories[0].id;
    renderList();
    if (problem) {
      depth = history.state?.depth ?? null;
      if (initial && performance.getEntriesByType('navigation')[0]?.type === 'reload') {
        tutor.resume(history.state?.answers);
      }
      const view = params.get('view') || 'question';
      const guide = guides.problems[problem.id];
      const line = Number(params.get('line')) - 1;
      const check = guide?.lines[line] && lineCheckpoints(guide.lines[line])[Number(params.get('check')) - 1];
      const show = ['code', 'explanation', 'prediction', 'check', 'review'].includes(view);
      openTutorial(problem.id, null, {
        line: Math.max(0, line), step: Math.max(0, Number(params.get('step')) - 1),
        kind: view === 'check' ? 'question' : view, checkpoint: show ? check?.question.id : null,
        questionOpen: !show && view !== 'collapsed', helpOpen: show, started: show
      });
    } else if (dialog.open) {
      rememberProblem();
      leaving = true;
      dialog.close();
    }
    restoring = false;
    if (!leaving) publish(true);
  }
  let launcher = null;
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const icon = direction => {
    const node = element('span', 'problem-icon icon-' + direction);
    node.setAttribute('aria-hidden', 'true');
    return node;
  };
  const categoryIcon = identity => {
    const namespace = 'http://www.w3.org/2000/svg';
    const node = document.createElementNS(namespace, 'svg');
    for (const [key, value] of Object.entries({class: 'category-glyph', viewBox: '0 0 32 32',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false'})) node.setAttribute(key, value);
    const use = document.createElementNS(namespace, 'use');
    use.setAttribute('href', new URL('../../../assets/icons/problem-categories.svg#' + identity, location.href).href);
    node.append(use);
    return node;
  };
  const viewKey = () => state.problem + ':' + state.line + ':' + state.step + ':' + dialog.dataset.tutorialView + ':' + dialog.dataset.checkpoint;
  function rememberViewPages() {
    if (!renderedView) return;
    const previous = viewPages.get(renderedView) || {};
    viewPages.set(renderedView, { code: codePager?.getPosition() ?? previous.code, tutor: tutor.getPosition() ?? previous.tutor });
  }
  function restoreViewPages() {
    const pages = viewPages.get(renderedView);
    if (!pages) return;
    codePager?.restorePosition(pages.code);
    tutor.restorePosition(pages.tutor);
  }
  function rememberProblem() {
    if (!state.problem) return;
    rememberViewPages();
    session.save(state.problem, { line: state.line, step: state.step, kind: dialog.dataset.tutorialView,
      checkpoint: dialog.dataset.checkpoint || null, questionOpen: question.open, helpOpen: help.open, started: state.started, examPage: examPager?.getPosition() });
  }
  function setDisclosure(details, open) {
    if (details.open === open) return;
    disclosureSync.set(details, open);
    details.open = open;
  }
  function isSyncedToggle(details) {
    const expected = disclosureSync.get(details);
    disclosureSync.delete(details);
    return expected === details.open;
  }
  function updateProblemNavigation(problem) {
    const nav = dialog.querySelector('.tutorial-problem-nav');
    nav.setAttribute('aria-label', 'Problems in ' + categoryLabel(problem));
    for (const [selector, direction, label] of [['.tutorial-problem-previous', -1, 'Previous'], ['.tutorial-problem-next', 1, 'Next']]) {
      const button = nav.querySelector(selector), target = session.neighbour(problem.id, direction);
      button.disabled = !target;
      button.setAttribute('aria-label', label + ' problem in ' + categoryLabel(problem));
      button.title = target ? label + ' problem: ' + target.title : label === 'Previous' ? 'First problem in this category' : 'Last problem in this category';
    }
  }
  function keepCodeVisible(node) {
    if (!!guides.problems[state.problem]) { codePager?.layout(true); return; }
    const overflow = node.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
    if (overflow > 0) body.scrollTop += overflow + 16;
  }
  function fitWorkspace() {
    if (!guides.problems[state.problem]) return;
    const bottom = body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBottom);
    if (question.open && !help.open) {
      if (dialog.dataset.questionLayout !== 'standard') { dialog.style.removeProperty('--exam-content-height'); return; }
      const gap = parseFloat(getComputedStyle(body).gap) || 0;
      const height = bottom - question.querySelector('summary').getBoundingClientRect().bottom - help.querySelector('summary').getBoundingClientRect().height - gap;
      dialog.style.setProperty('--exam-content-height', Math.max(0, Math.floor(height)) + 'px');
      examPager?.layout(); return;
    }
    if (!help.open) return;
    const top = help.querySelector('summary').getBoundingClientRect().bottom;
    dialog.style.setProperty('--tutorial-workspace-height', Math.max(0, Math.floor(bottom - top)) + 'px');
    codePager?.layout(); tutor.layout();
  }
  function syncCategoryPanel() {
    const exam = state.collection === 'exam', picker = compactCategories.matches;
    categoryPanel.setAttribute('role', picker ? 'region' : 'tabpanel');
    categoryPanel.setAttribute('aria-labelledby', picker ? 'problem-category-title' : exam ? 'category-' + state.category : 'practice-category-' + state.practiceCategory);
  }
  compactCategories.addEventListener('change', syncCategoryPanel);
  function renderList() {
    const exam = state.collection === 'exam';
    document.querySelectorAll('[data-collection]').forEach(button => {
      const selected = button.dataset.collection === state.collection;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    document.getElementById('problem-panel').setAttribute('aria-labelledby', 'collection-' + state.collection);
    categoryTabs.hidden = !exam;
    categoryPicker.hidden = !exam;
    categorySelect.value = state.category;
    practiceTabs.hidden = exam;
    practicePicker.hidden = exam;
    practiceSelect.value = state.practiceCategory;
    document.querySelectorAll('[data-category]').forEach(button => {
      const selected = button.dataset.category === state.category;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll('[data-practice-category]').forEach(button => {
      const selected = button.dataset.practiceCategory === state.practiceCategory;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      const count = collectionProblems(data, state.collection, button.dataset.practiceCategory).length;
      let badge = button.querySelector('.category-count');
      if (!badge) { badge = element('span', 'category-count'); badge.setAttribute('aria-hidden', 'true'); button.append(badge); }
      badge.hidden = count === 0; badge.textContent = String(count);
    });
    const title = exam ? categoryNames.get(state.category) : collectionNames[state.collection] + ' | ' + practiceNames.get(state.practiceCategory);
    syncCategoryPanel();
    document.getElementById('problem-category-title').replaceChildren(
      categoryIcon(exam ? state.category : state.practiceCategory), element('span', 'category-heading-name', title));
    categoryPicker.querySelector('.category-picker-icon').replaceChildren(categoryIcon(state.category));
    practicePicker.querySelector('.category-picker-icon').replaceChildren(categoryIcon(state.practiceCategory));
    const problems = collectionProblems(data, state.collection, exam ? state.category : state.practiceCategory);
    document.querySelector('.problem-count-summary').textContent = problems.length + (problems.length === 1 ? ' problem' : ' problems');
    for (const option of practiceSelect.options) {
      const count = collectionProblems(data, state.collection, option.value).length;
      option.textContent = practiceShortNames.get(option.value) + (count ? ' (' + count + ')' : '');
    }
    list.setAttribute('aria-label', title + (title.endsWith('problems') ? '' : ' problems'));
    list.replaceChildren();
    problems.forEach((problem, index) => {
      const item = element('li');
      const button = element('button', 'problem-row');
      button.type = 'button';
      button.dataset.problem = problem.id;
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'tutorial-modal');
      const open = element('span', 'problem-open');
      open.append(element('span', '', exam ? 'Open question' : 'Open problem'), icon('right'));
      button.append(element('span', 'problem-number', String(index + 1).padStart(2, '0')), element('span', 'problem-title', problem.title), open);
      item.append(button);
      list.append(item);
    });
    const empty = document.querySelector('.problem-empty');
    empty.hidden = problems.length > 0;
    empty.textContent = exam ? 'No problems in this section yet.' : 'No problems in this category yet.';
    document.querySelector('.problem-list-scroll').scrollTop = 0;
    publish();
    document.querySelector('.problem-announcement').textContent = title + '. ' + problems.length + (problems.length === 1 ? ' problem.' : ' problems.');
  }
  function renderTypedCode(lines, animate) {
    const language = allProblems.find(problem => problem.id === state.problem)?.language || 'python';
    const space = element('div', 'tutorial-code-space');
    const pre = element('pre', 'tutorial-code-editor');
    const code = element('code');
    pre.setAttribute('aria-label', (language === 'sql' ? 'SQL' : 'Python') + ' code, line ' + (state.line + 1) + ' of ' + lines.length);
    let activeText;
    lines.slice(0, state.line + 1).forEach((line, index) => {
      const row = element('span', 'tutorial-code-line' + (index === state.line ? ' is-current' : ''));
      row.dataset.line = String(index + 1);
      const text = element('span', 'tutorial-code-text');
      renderCode(text, line.text, index === state.line ? 0 : line.text.length, language);
      row.append(text);
      code.append(row);
      if (index === state.line) activeText = text;
    });
    pre.append(code);
    space.append(pre); content.append(space);
    codePager = window.CSRTutorialFit.createPager(space, pre, () => [...code.children], 'code');
    const instant = !animate || !help.open || reducedMotion.matches;
    pre.classList.toggle('is-typing', !instant);
    pre.setAttribute('aria-busy', String(!instant));
    typewriter.play(lines[state.line].text, {
      instant,
      write: text => {
        renderCode(activeText, lines[state.line].text, text.length, language);
        if (help.open) keepCodeVisible(activeText);
      },
      onCharacter: character => typingSound.tap(character),
      done: () => {
        pre.classList.remove('is-typing');
        pre.setAttribute('aria-busy', 'false');
      }
    });
    return activeText;
  }
  function renderStep(animate = true) {
    rememberViewPages();
    typewriter.cancel();
    typingSound.stop();
    completion.stop();
    codePager = null;
    const problem = allProblems.find(item => item.id === state.problem);
    if (!problem) return;
    const typed = isTypedTutorial(problem);
    soundToggle.hidden = !typed;
    const lines = typed ? tutorialCodeLines(problem, guides.problems[problem.id]) : null;
    const frames = typed ? framesFor(problem) : null;
    let kind = 'explanation';
    if (typed) {
      state.frame = Math.max(0, Math.min(state.frame, frames.length - 1));
      state.line = frames[state.frame].line; kind = frames[state.frame].kind;
      state.step = frameStep(frames[state.frame], lines);
    }
    dialog.dataset.tutorialView = kind;
    dialog.dataset.checkpoint = typed ? frames[state.frame].checkpoint || '' : '';
    renderedView = viewKey();
    state.step = Math.max(0, Math.min(state.step, problem.steps.length - 1));
    const step = problem.steps[state.step];
    dialog.querySelector('.tutorial-path').textContent = problemCollection(problem) === 'exam' ? 'Exam questions / ' + categoryLabel(problem) : categoryLabel(problem);
    document.getElementById('tutorial-title').textContent = problem.title;
    updateProblemNavigation(problem);
    dialog.querySelector('.tutorial-step-title').textContent = 'Step ' + (state.step + 1) + '. ' + step.title;
    const steps = dialog.querySelector('.tutorial-steps');
    steps.replaceChildren();
    problem.steps.forEach((item, index) => {
      const button = element('button', 'tutorial-step-button', String(index + 1));
      button.type = 'button';
      button.dataset.step = String(index);
      button.setAttribute('aria-label', 'Step ' + (index + 1) + '. ' + item.title);
      if (index === state.step) button.setAttribute('aria-current', 'step');
      steps.append(button);
    });
    content.replaceChildren();
    let activeText;
    if (typed) {
      const guide = guides.problems[problem.id];
      const intro = guide.stageReviews ? kind === 'review' ? 'Review this stage alongside the code.' : guide.lines[state.line].title + '.' : guide.lines[state.line].stageDescription || step.blocks.find(block => block.type === 'paragraph')?.text;
      if (intro) content.append(element('p', '', intro));
      activeText = renderTypedCode(lines, animate && (kind === 'code' || kind === 'explanation'));
    } else {
      step.blocks.forEach(block => {
      if (block.type === 'code') {
        const pre = element('pre');
        pre.append(element('code', '', block.text));
        content.append(pre);
      } else {
        const className = block.type === 'question' ? 'understanding-question' : block.type === 'error' ? 'common-error' : '';
        content.append(element('p', className, block.text));
      }
    });
    }
    if (typed && help.open && kind !== 'code') tutor.show(problem.id, state.line, kind, state.step, frames[state.frame].checkpoint);
    else tutor.hide();
    const last = typed ? state.frame === frames.length - 1 : state.step === problem.steps.length - 1;
    const progress = 'Step ' + (state.step + 1) + ' of ' + problem.steps.length;
    const counter = dialog.querySelector('.tutorial-counter');
    counter.hidden = typed; counter.textContent = typed ? '' : progress;
    dialog.querySelector('.tutorial-back').disabled = typed ? state.frame === 0 : state.step === 0;
    dialog.querySelector('.tutorial-next').disabled = typed && last;
    dialog.querySelector('[data-next-label]').textContent = last ? typed ? 'End' : 'Done' : typed ? frames[state.frame + 1].kind === 'review' ? 'Review' : frames[state.frame + 1].line === state.line ? frames[state.frame + 1].kind === 'prediction' ? 'Predict' : frames[state.frame + 1].kind === 'question' ? 'Question' : 'Explain line' : 'Next line' : 'Next';
    dialog.querySelector('.tutorial-next .problem-icon').hidden = last;
    refreshCheckpointControls();
    dialog.querySelector('.tutorial-announcement').textContent = help.open ? problem.title + '. Step ' + (state.step + 1) + '. ' + step.title + (typed ? '. Line ' + (state.line + 1) + ' of ' + lines.length + (kind === 'prediction' ? '. Predict the next step.' : '') : '') : problem.title + (problemCollection(problem) === 'exam' ? '. Exam question.' : '. Problem.') + ' Tutorial collapsed.';
    if (typed && help.open) { fitWorkspace(); codePager?.layout(true); restoreViewPages(); }
    else if (help.open) {
      body.scrollTop += help.getBoundingClientRect().top - body.getBoundingClientRect().top - parseFloat(getComputedStyle(body).paddingTop);
      if (activeText) keepCodeVisible(activeText);
    } else body.scrollTop = 0;
    publish();
  }
  function openTutorial(id, button, requested) {
    const problem = allProblems.find(item => item.id === id);
    if (!problem) return;
    rememberProblem();
    typewriter.cancel(); typingSound.stop(); completion.stop(); tutor.hide();
    codePager = null; renderedView = null;
    const saved = requested ?? session.get(id);
    launcher = button || list.querySelector('[data-problem="' + id + '"]') || launcher;
    dialog.dataset.problem = problem.id;
    dialog.dataset.guided = String(isTypedTutorial(problem));
    const sqlQuestion = problem.database && problem.language === 'sql';
    const practiceQuestion = problemCollection(problem) !== 'exam';
    dialog.dataset.questionLayout = sqlQuestion ? 'sql' : practiceQuestion ? 'practice' : 'standard';
    question.querySelector('summary').textContent = practiceQuestion ? 'Problem' : 'Exam question';
    dialog.setAttribute('closedby', isTypedTutorial(problem) ? 'none' : 'closerequest');
    state.problem = id;
    state.step = saved?.step || 0;
    state.line = saved?.line || 0;
    state.started = saved?.started || false;
    state.frame = saved && isTypedTutorial(problem) ? Math.min(findPositionFrame(framesFor(problem), tutorialCodeLines(problem, guides.problems[id]), saved, frameStep), limitFor(problem, framesFor(problem))) : 0;
    setDisclosure(question, saved?.questionOpen ?? true);
    setDisclosure(help, saved?.helpOpen ?? false);
    footer.hidden = !help.open;
    const questionContent = dialog.querySelector('.tutorial-question-content');
    questionContent.replaceChildren();
    const questionText = sqlQuestion ? renderDatabaseQuestion(problem) : isTypedTutorial(problem) ? element('div', 'tutorial-question-text') : questionContent;
    if (practiceQuestion) questionText.classList.add('practice-question');
    if (!sqlQuestion) {
      problem.question.context.forEach(text => questionText.append(element('p', '', text)));
      if (problem.question.givenCode) {
        problem.question.givenCode.split('\n').forEach(text => {
          const line = element('p', 'exam-given-code', text || ' ');
          line.dataset.fitText = 'true'; questionText.append(line);
        });
      }
      questionText.append(element('p', '', problem.question.command || 'Write an algorithm that:'));
      const requirements = element('ol');
      problem.question.requirements.forEach((text, index) => { const item = element('li', '', text); item.value = index + 1; requirements.append(item); });
      questionText.append(requirements);
      if (problem.question.example) {
        const example = element('div', 'practice-example');
        const sample = problem.question.example;
        const entered = sample.inputs.map((value, index) => sample.inputLabels?.[index] ? sample.inputLabels[index] + ' ' + value : value).join('\n');
        const values = [sample.given, entered].filter(Boolean).join('\n');
        for (const [kind, label, value] of [['inputs', 'Test values', values], ['result', 'Expected result', sample.output.trimEnd()]]) {
          const column = element('div', 'practice-example-panel practice-example-' + kind);
          column.append(element('strong', '', label), element('pre', '', value)); example.append(column);
        }
        questionText.append(example);
      }
      if (problem.question.marks) questionText.append(element('p', 'tutorial-question-marks', '(' + problem.question.marks + ' marks)'));
    }
    examPager = null;
    if (isTypedTutorial(problem)) {
      questionContent.append(questionText);
      if (dialog.dataset.questionLayout === 'standard') examPager = window.CSRTutorialFit.createPager(questionContent, questionText, () => [...questionText.querySelectorAll(':scope > p, :scope > ol > li')], 'exam question');
    }
    renderStep(false);
    if (!dialog.open) dialog.showModal();
    refreshCompletion();
    if (isTypedTutorial(problem) && !restoring) void typingSound.unlock();
    fitWorkspace();
    examPager?.restorePosition(saved?.examPage);
    restoreViewPages();
  }
  help.addEventListener('toggle', () => {
    if (!dialog.open || isSyncedToggle(help)) return;
    if (!!guides.problems[state.problem] && help.open) setDisclosure(question, false);
    footer.hidden = !help.open;
    if (state.problem && help.open) { const animate = !state.started; state.started = true; renderStep(animate); }
    else { rememberViewPages(); typewriter.cancel(); typingSound.stop(); completion.stop(); tutor.hide(); refreshCompletion(); fitWorkspace(); publish(); }
  });
  help.querySelector('summary').addEventListener('click', () => { if (!!guides.problems[state.problem] && !help.open) void typingSound.unlock(); });
  soundToggle.addEventListener('click', () => typingSound.setEnabled(!typingSound.enabled));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { typingSound.stop(); completion.stop(); } });
  window.addEventListener('pagehide', typingSound.dispose);
  window.addEventListener('pagehide', completion.stop);
  question.addEventListener('toggle', () => {
    if (!dialog.open || isSyncedToggle(question)) return;
    if (guides.problems[state.problem] && question.open && help.open) help.open = false;
    else publish();
    fitWorkspace();
  });
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) { typewriter.finish(); completion.stop(); } });
  compactView.addEventListener('change', () => {
    if (!guides.problems[state.problem]) return;
    const problem = allProblems.find(item => item.id === state.problem), frames = framesFor(problem);
    const kind = dialog.dataset.tutorialView;
    const lines = tutorialCodeLines(problem, guides.problems[problem.id]);
    state.frame = Math.min(findPositionFrame(frames, lines, {line: state.line, step: state.step, kind, checkpoint: dialog.dataset.checkpoint}, frameStep), limitFor(problem, frames));
    renderStep(false);
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-problem]');
    if (button) openTutorial(button.dataset.problem, button);
  });
  document.querySelector('.problem-collections').addEventListener('click', event => {
    const button = event.target.closest('[data-collection]');
    if (!button) return;
    state.collection = button.dataset.collection;
    renderList();
  });
  categoryTabs.addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    state.category = button.dataset.category;
    renderList();
  });
  categorySelect.addEventListener('change', () => {
    state.category = categorySelect.value;
    renderList();
  });
  practiceTabs.addEventListener('click', event => {
    const button = event.target.closest('[data-practice-category]');
    if (!button) return;
    state.practiceCategory = button.dataset.practiceCategory;
    renderList();
  });
  practiceSelect.addEventListener('change', () => {
    state.practiceCategory = practiceSelect.value;
    renderList();
  });
  document.querySelectorAll('[role="tablist"]').forEach(tablist => {
    tablist.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = [...tablist.querySelectorAll('[role="tab"]')];
      const current = tabs.indexOf(event.target);
      if (current < 0) return;
      event.preventDefault();
      let next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next].click();
      tabs[next].focus();
    });
  });
  dialog.querySelector('.tutorial-steps').addEventListener('click', event => {
    const button = event.target.closest('[data-step]');
    if (!button) return;
    const targetStep = Number(button.dataset.step);
    const problem = allProblems.find(item => item.id === state.problem);
    if (isTypedTutorial(problem)) {
      void typingSound.unlock();
      const lines = tutorialCodeLines(problem, guides.problems[problem.id]);
      const target = framesFor(problem).findIndex(frame => frameStep(frame, lines) === targetStep);
      if (!canVisitFrame(target)) return;
      state.frame = target;
    } else state.step = targetStep;
    renderStep();
    dialog.querySelector('[data-step="' + state.step + '"]').focus();
  });
  dialog.querySelector('.tutorial-back').addEventListener('click', () => {
    const problem = allProblems.find(item => item.id === state.problem);
    if (isTypedTutorial(problem)) state.frame--;
    else state.step--;
    renderStep(false);
    if (state.step === 0) dialog.querySelector('[data-step="0"]').focus();
  });
  dialog.querySelector('.tutorial-next').addEventListener('click', () => {
    const problem = allProblems.find(item => item.id === state.problem);
    if (isTypedTutorial(problem)) {
      if (!canVisitFrame(state.frame + 1)) return;
      void typingSound.unlock();
      typewriter.finish();
      const frames = framesFor(problem);
      if (state.frame === frames.length - 1) requestClose('done');
      else { const line = state.line; state.frame++; renderStep(frames[state.frame].line !== line); }
      return;
    }
    if (state.step === problem.steps.length - 1) requestClose('done');
    else { state.step++; renderStep(); }
  });
  dialog.querySelector('.tutorial-problem-nav').addEventListener('click', event => {
    const button = event.target.closest('[data-problem-direction]');
    if (!button || button.disabled) return;
    const target = session.neighbour(state.problem, Number(button.dataset.problemDirection));
    if (!target) return;
    openTutorial(target.id);
    (button.disabled ? dialog.querySelector('[data-problem-direction="' + (-Number(button.dataset.problemDirection)) + '"]') : button).focus();
  });
  dialog.querySelector('.tutorial-close').addEventListener('click', () => requestClose('close-button'));
  dialog.addEventListener('close', () => {
    if (dialog.open) { leaving = false; return; }
    typewriter.cancel();
    typingSound.stop();
    completion.reset();
    if (!leaving) { tutor.reset(); session.clear(); viewPages.clear(); }
    disclosureSync.clear(); renderedView = null;
    codePager = null; examPager = null;
    state.problem = null;
    if (!leaving && depth > 0 && history.state?.depth === depth) history.go(-depth);
    else publish(true);
    leaving = false;
    if (launcher?.isConnected) launcher.focus();
  });
  routes.listen(url => restoreRoute(url));
  restoreRoute(routes.read(), true);
})();
