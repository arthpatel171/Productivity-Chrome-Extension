// Lets the real workspace run in a plain page, on a clock the video controls.
window.__now = new Date(2027, 0, 12, 14, 40).getTime();
{
  const RealDate = Date;
  window.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(window.__now); }
    static now() { return window.__now; }
  };
  window.setInterval = () => 0;
  const theme = new URLSearchParams(location.search).get('theme') || 'light';
  const seed = {
    settings: { theme }, tasks: [],
    notes: [
      { id: 'n1', title: 'Project proposal', blocks: [{ id: 'b1', title: 'Key points', html: '', collapsed: false, width: 100, height: 330, fontFamily: 'Inter, sans-serif' }] },
      { id: 'n2', title: 'Reading list', blocks: [] }, { id: 'n3', title: 'Spanish vocabulary', blocks: [] }
    ]
  };
  window.chrome = {
    storage: { local: { get: async () => seed, set: async () => {}, remove: async () => {} }, onChanged: { addListener() {} } },
    runtime: { sendMessage: async () => ({ ok: true }) }
  };
}
