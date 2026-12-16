// Gives app.js the same `claude.use('desktop')` API the Claude desktop app provides,
// backed by the native code in main.swift. Runs before the page's own scripts.
(() => {
const call = (op, arg) => window.webkit.messageHandlers.native.postMessage({op, arg: arg === undefined ? null : arg});
const handlers = {menu: {}, tray: {}};

// Functions can't cross to Swift, so each click handler is kept here under an id
function strip(items, kind){
  return items.map(i => {
    const o = {label: i.label || '', role: i.role || '', type: i.type || '', accelerator: i.accelerator || ''};
    if(i.submenu) o.submenu = strip(i.submenu, kind);
    if(i.click){ o.id = kind + ':' + Object.keys(handlers[kind]).length; handlers[kind][o.id] = i.click; }
    return o;
  });
}
const states = async () => ({notifications: await call('notifyState'), 'menu-bar': 'granted', overlay: 'granted'});

const desktop = {
  app: {dock: {setIcon: async () => {}, setBadge: t => call('badge', t)}},
  os: {platform: async () => 'darwin'},
  permissions: {
    state: async name => { const s = await states(); return name ? s[name] : s; },
    request: async names => { if(names.includes('notifications')) await call('notifyRequest'); return states(); },
    manage: () => call('notifySettings')
  },
  notification: {show: o => call('notify', o.body || '')},
  tray: {set: o => { handlers.tray = {}; return call('tray', {icon: o.icon, title: o.title || '', toolTip: o.toolTip || '', menu: strip(o.menu || [], 'tray')}); }},
  Menu: {setApplicationMenu: items => { handlers.menu = {}; return call('menu', strip(items, 'menu')); }},
  window: {
    show: () => call('show'),
    setOptions: o => call('view', o.alwaysOnTop ? 'mini' : 'full').then(() => ({applied: 'now', reloading: false})),
    getBounds: () => call('getBounds'),
    setBounds: b => call('setBounds', b),
    place: () => call('place'),
    setIgnoreMouseEvents: v => call('ignoreMouse', v)
  }
};
window.claude = {use: async name => name === 'desktop' ? desktop : null};

window.__native = {
  fire: id => { const f = handlers[id.split(':')[0]][id]; if(f) f(); },
  // While clicks pass through the companion window it gets no mouse events, so Swift reports the pointer here
  pointer: (x, y) => (document.elementFromPoint(x, y) || document.documentElement).dispatchEvent(new MouseEvent('mousemove', {bubbles: true, clientX: x, clientY: y})),
  exportTasks: () => JSON.stringify({app: 'day-todo', v: 1, items: dayTodo.readTasks().list}, null, 2),
  // Adds tasks that aren't here yet and never overwrites existing ones. Returns how many were added, -1 for a wrong file, or -2 when there is no room to save.
  // Every task goes through app.js's own check, and nothing is stored until all of them have.
  importTasks: text => {
    let d; try{ d = JSON.parse(text); }catch{ return -1; }
    if(!d || d.app !== 'day-todo' || !Array.isArray(d.items)) return -1;
    const items = dayTodo.readTasks().list, have = new Set(items.map(i => i.id)), before = items.length;
    for(const i of d.items.map(dayTodo.cleanTask)){
      if(!i || have.has(i.id)) continue;
      have.add(i.id); items.push(i);
    }
    try{ localStorage.setItem('dt.items', JSON.stringify(items)); }catch{ return -2; }
    return items.length - before;
  }
};

// WebKit shows an example time (12:30) in an empty time field. Fade it so it doesn't look like a set time.
document.addEventListener('DOMContentLoaded', () => {
  const at = document.querySelector('#newat');
  const paint = () => { at.style.opacity = at.value ? '' : '.4'; };
  at.addEventListener('input', paint);
  document.querySelector('#add').addEventListener('submit', () => setTimeout(paint));
  paint();
});

// WKWebView ignores `app-region: drag`, so window dragging starts here
document.addEventListener('mousedown', e => {
  if(e.button !== 0 || e.target.closest('button,input,select,a')) return;
  const bar = e.target.closest('.app .bar') || (e.target.matches('.app .side') && e.clientY < 52);
  if(bar && e.detail === 2) call('zoom');
  else if(bar || e.target.closest('.bub header, .grip')) call('drag');
});
})();
