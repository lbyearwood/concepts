import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../assets/account-menu.mjs',import.meta.url),'utf8')
  .replace(/^import .*$/gm,'').replaceAll('export function ','function ');

// Exercise the same control used outside the teacher dashboard, including
// timer and visibility changes, without waiting 30 seconds per update.
function fixture() {
  class Element {
    constructor() {
      this.children = [];
      this.attributes = {};
      this.classList = new Set();
      this.classList.remove = value => this.classList.delete(value);
      this.classList.toggle = (value,on) => on ? this.classList.add(value) : this.classList.delete(value);
    }
    append(...items) { this.children.push(...items); }
    setAttribute(key,value) { this.attributes[key] = value; }
    querySelector() { return { cloneNode:() => new Element() }; }
    replaceWith() {}
    addEventListener() {}
  }
  const handlers = {}, requests = [], tasks = new Map();
  let timer = 0, result = { unread:1 };
  const listen = (name,fn) => { handlers[name] = fn; };
  const document = { createElement:() => new Element(), addEventListener:listen };
  const scope = {
    document, URL, window:{ addEventListener:listen, CSRRoutes:{ visit:()=>'visit' } },
    setTimeout(fn,delay) { tasks.set(++timer,{fn,delay}); return timer; },
    clearTimeout(id) { tasks.delete(id); },
    api(path,data) { requests.push([path,data.visit,data.summary]); return result; }
  };
  vm.runInNewContext(source,scope);
  const anchor = new Element();
  anchor.href = 'https://csrevision.org.uk/login.html';
  const menu = scope.pageAccount(anchor);
  const [bell] = menu.wrapper.children.filter(el => el.id === 'message-bell');
  function tick(expectedDelay) {
    assert.equal(tasks.size,1);
    const [id,task] = tasks.entries().next().value;
    assert.equal(task.delay,expectedDelay);
    tasks.delete(id);
    return task.fn();
  }
  return { menu,bell,handlers,document,requests,tasks,tick,reply:value=>{result=value;} };
}

test('a teacher sees alerts in the shared header without first opening Messages',async () => {
  const {menu,bell,handlers,document,requests,tasks,tick,reply} = fixture();
  assert.ok(bell.hidden);
  menu.update({teacher:false});
  assert.ok(bell.hidden);
  assert.equal(tasks.size,0);
  menu.update({teacher:true});
  assert.equal(bell.hidden,false);
  assert.equal(bell.href,'https://csrevision.org.uk/messages.html');
  await tick(0);
  assert.deepEqual(requests,[['/tests/messages','visit',true]]);
  assert.equal(bell.attributes['aria-label'],'Messages, 1 unread test');
  assert.ok(bell.classList.has('unread'));
  reply({unread:2});
  await tick(30000);
  assert.equal(bell.children[0].textContent,'2');
  document.hidden = true;
  handlers.visibilitychange();
  assert.equal(tasks.size,0);
  document.hidden = false;
  reply({unread:0});
  handlers.visibilitychange();
  await tick(0);
  assert.equal(bell.classList.has('unread'),false);
  assert.equal(bell.children[0].hidden,true);
  assert.ok(requests.every(call=>call[2]));
  handlers.pagehide();
  assert.ok(bell.hidden);
  assert.equal(tasks.size,0);
});

test('one poll serves the inbox and bell and stale replies cannot restore a count after sign-out',async () => {
  const {menu,bell,requests,tasks,tick,reply} = fixture();
  const received = [];
  menu.update({teacher:true});
  menu.notifications.watch(items=>received.push(items));
  reply({unread:1,messages:['submitted']});
  await tick(0);
  assert.deepEqual(requests,[['/tests/messages','visit',false]]);
  assert.deepEqual(received,[['submitted']]);
  menu.notifications.pause();
  assert.equal(tasks.size,0);
  menu.notifications.watch();
  let finish;
  reply(new Promise(resolve=>{finish=resolve;}));
  const pending = tick(0);
  menu.update(null);
  finish({unread:2});
  await pending;
  assert.ok(bell.hidden);
  assert.ok(!bell.classList.has('unread'));
  assert.equal(bell.children[0].textContent,'');
  assert.equal(tasks.size,0);
});
