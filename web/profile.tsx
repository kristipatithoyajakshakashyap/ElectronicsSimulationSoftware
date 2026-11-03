// Profile (React): the user's projects (open, rename, duplicate, delete) and account settings.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, me, logout } from './api.js';
import { avatarSvg, randomAvatar } from './avatar.js';

interface Avatar { seed: string; palette: number }
interface User { id: number; email: string; name: string; avatar: Avatar; prefs: { theme?: string; style?: string; lang?: string; ui?: string; bench?: { preset?: string } }; createdAt: string }
interface Project { id: string; name: string; thumbnail: string | null; createdAt: string; updatedAt: string }
type Msg = { text: string; ok: boolean } | null;
type Ask = { title: string; text?: string; value?: string; ok?: string; danger?: boolean };

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const AvatarImg = ({ avatar, name, className = 'avatar' }: { avatar: Avatar; name: string; className?: string }) => (
  <span className={className} dangerouslySetInnerHTML={{ __html: avatarSvg(avatar, name) }} />
);
const Note = ({ id, msg }: { id: string; msg: Msg }) => <div id={id} className={`msg ${msg ? (msg.ok ? 'ok' : 'err') : ''}`}>{msg?.text}</div>;

/** A small modal: confirm (no input) or prompt (with input). Resolves to the value, true, or null. */
function useDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [cfg, setCfg] = useState<Ask | null>(null);
  const resolver = useRef<(v: string | boolean | null) => void>(() => {});
  const ask = (c: Ask) => new Promise<string | boolean | null>((resolve) => {
    resolver.current = resolve;
    setCfg(c);
    requestAnimationFrame(() => { ref.current?.showModal(); if (c.value !== undefined) input.current?.select(); });
  });
  const dialog = (
    <dialog ref={ref} onClose={() => {
      const d = ref.current!;
      resolver.current(d.returnValue === 'ok' ? (cfg?.value !== undefined ? (input.current?.value.trim() ?? '') : true) : null);
    }}>
      <form method="dialog">
        <h3>{cfg?.title}</h3>
        <p>{cfg?.text}</p>
        {cfg?.value !== undefined && <div className="field"><input className="input" ref={input} defaultValue={cfg.value} key={cfg.title + cfg.value} maxLength={120} /></div>}
        <div className="row">
          <button className="btn" value="cancel" formNoValidate>Cancel</button>
          <button className={`btn ${cfg?.danger ? 'danger solid' : 'primary'}`} value="ok">{cfg?.ok || 'OK'}</button>
        </div>
      </form>
    </dialog>
  );
  return { ask, dialog };
}

// ------------------------------------------------------------------ projects
function Projects({ projects, setProjects, ask }: { projects: Project[]; setProjects: (fn: (p: Project[]) => Project[]) => void; ask: (c: Ask) => Promise<string | boolean | null> }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const [menu, setMenu] = useState<string | null>(null);
  useEffect(() => { const close = () => setMenu(null); document.addEventListener('click', close); return () => document.removeEventListener('click', close); }, []);
  const list = useMemo(() => projects.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => (
    sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? +new Date(b.createdAt) - +new Date(a.createdAt) : +new Date(b.updatedAt) - +new Date(a.updatedAt))), [projects, q, sort]);
  const act = async (what: 'open' | 'rename' | 'duplicate' | 'delete', p: Project) => {
    setMenu(null);
    try {
      if (what === 'open') location.href = `/app?project=${p.id}`;
      else if (what === 'rename') {
        const name = await ask({ title: 'Rename project', value: p.name, ok: 'Rename' });
        if (typeof name !== 'string' || !name || name === p.name) return;
        const upd: Project = await api(`/projects/${p.id}`, { method: 'PUT', body: { name } });
        setProjects((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...upd } : x)));
      } else if (what === 'duplicate') {
        const copy: Project = await api(`/projects/${p.id}/duplicate`, { method: 'POST', body: {} });
        setProjects((ps) => [copy, ...ps]);
      } else if (what === 'delete') {
        if (!(await ask({ title: `Delete “${p.name}”?`, text: 'The project is removed permanently.', ok: 'Delete', danger: true }))) return;
        await api(`/projects/${p.id}`, { method: 'DELETE', body: {} });
        setProjects((ps) => ps.filter((x) => x.id !== p.id));
      }
    } catch (err) { await ask({ title: 'Something went wrong', text: errText(err), ok: 'Close' }); }
  };
  const newCard = <button className="card new-card" onClick={() => { location.href = '/app'; }}>+ New project</button>;
  return (
    <div className="panel">
      <div className="toolbar">
        <input className="input" type="search" placeholder="Search projects" aria-label="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="recent">Last edited</option><option value="name">Name</option><option value="created">Date created</option>
        </select>
        <span className="count">{`${projects.length} project${projects.length === 1 ? '' : 's'}`}</span>
      </div>
      <div className="projects">
        {!projects.length ? <>{newCard}<div className="empty" style={{ gridColumn: '1/-1' }}>No projects yet. Start one and it is saved here automatically.</div></>
          : !list.length ? <div className="empty" style={{ gridColumn: '1/-1' }}>No projects match your search.</div>
          : <>{newCard}{list.map((p) => (
            <article className="card proj" key={p.id} data-id={p.id}>
              <div className="thumb" title="Open" onClick={() => act('open', p)}>
                {p.thumbnail ? <img src={p.thumbnail} alt="" /> : <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 2l9 5v10l-9 5-9-5V7z" /></svg>}
              </div>
              <div className="body">
                <div className="t"><h3 title={p.name}>{p.name}</h3><div className="when">Edited {ago(p.updatedAt)}</div></div>
                <div className="more">
                  <button aria-label="Project actions" data-act="menu" onClick={(e) => { e.stopPropagation(); setMenu(menu === p.id ? null : p.id); }}>⋯</button>
                  <div className="dropdown card" hidden={menu !== p.id} onClick={(e) => e.stopPropagation()}>
                    <button data-act="open" onClick={() => act('open', p)}>Open</button>
                    <button data-act="rename" onClick={() => act('rename', p)}>Rename</button>
                    <button data-act="duplicate" onClick={() => act('duplicate', p)}>Duplicate</button>
                    <button data-act="delete" onClick={() => act('delete', p)} style={{ color: 'var(--danger)' }}>Delete</button>
                  </div>
                </div>
              </div>
            </article>
          ))}</>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ settings
const MATS: [string, string][] = [['', 'Theme default'], ['cutting-green', 'Green cutting mat'], ['esd-blue', 'Blue ESD mat'], ['esd-gray', 'Grey ESD mat'], ['engineering', 'Engineering grid'],
  ['blueprint-paper', 'Drafting paper (cream)'], ['blueprint', 'Blueprint'], ['black', 'Black silicone mat'], ['white', 'White lab bench'], ['wood', 'Wooden workbench']];
type Section = 'profile' | 'password' | 'prefs' | 'danger';

function Settings({ user, setUser, projectCount, ask }: { user: User; setUser: (u: User) => void; projectCount: number; ask: (c: Ask) => Promise<string | boolean | null> }) {
  const [sec, setSec] = useState<Section>('profile');
  const [name, setName] = useState(user.name);
  const [draft, setDraft] = useState<Avatar | null>(null);
  const [pw, setPw] = useState({ cur: '', next: '', again: '' });
  const [prefs, setPrefs] = useState({ theme: user.prefs.theme || 'light', style: user.prefs.style || 'realistic', lang: user.prefs.lang || 'cpp', ui: user.prefs.ui || 'studio', mat: user.prefs.bench?.preset || '' });
  const [del, setDel] = useState({ pw: '', confirm: '' });
  const [msg, setMsg] = useState<Record<Section, Msg>>({ profile: null, password: null, prefs: null, danger: null });
  const say = (s: Section, text: string, ok = false) => setMsg((m) => ({ ...m, [s]: { text, ok } }));

  const saveProfile = async () => {
    try {
      setUser({ ...user, ...(await api('/me', { method: 'PATCH', body: { name, ...(draft ? { avatar: draft } : {}) } })) });
      setDraft(null);
      say('profile', 'Saved.', true);
    } catch (e) { say('profile', errText(e)); }
  };
  const savePw = async () => {
    if (pw.next.length < 8) return say('password', 'Use a new password of at least 8 characters.');
    if (pw.next !== pw.again) return say('password', 'The new passwords do not match.');
    try {
      await api('/me/password', { method: 'POST', body: { current: pw.cur, next: pw.next } });
      setPw({ cur: '', next: '', again: '' });
      say('password', 'Password changed. Other devices were signed out.', true);
    } catch (e) { say('password', errText(e)); }
  };
  const savePrefs = async () => {
    const body = { theme: prefs.theme, style: prefs.style, lang: prefs.lang, ui: prefs.ui, bench: prefs.mat ? { preset: prefs.mat } : {} };
    try {
      setUser({ ...user, ...(await api('/me', { method: 'PATCH', body: { prefs: body } })) });
      document.documentElement.dataset.theme = prefs.theme;
      say('prefs', 'Saved. They apply the next time the builder opens.', true);
    } catch (e) { say('prefs', errText(e)); }
  };
  const deleteAccount = async () => {
    if (del.confirm !== 'DELETE') return say('danger', 'Type DELETE to confirm.');
    if (!(await ask({ title: 'Delete your account?', text: `Your account and ${projectCount} project(s) are deleted permanently.`, ok: 'Delete account', danger: true }))) return;
    try {
      await api('/me', { method: 'DELETE', body: { password: del.pw, confirm: 'DELETE' } });
      location.href = '/';
    } catch (e) { say('danger', errText(e)); }
  };
  const NAV: [Section, string][] = [['profile', 'Profile'], ['password', 'Password'], ['prefs', 'Preferences'], ['danger', 'Delete account']];
  return (
    <div className="panel">
      <div className="settings">
        <nav>{NAV.map(([k, l]) => <button key={k} data-sec={k} aria-current={sec === k} onClick={() => setSec(k)}>{l}</button>)}</nav>
        <div>
          {sec === 'profile' && (
            <section className="card">
              <h2>Profile</h2><p className="hint">How you appear in OpenBench.</p>
              <div className="avatar-row"><AvatarImg avatar={draft || user.avatar} name={name || user.name} />
                <div><button className="btn sm" id="shuffle" onClick={() => setDraft(randomAvatar())}>Shuffle avatar</button><p className="hint" style={{ margin: '8px 0 0' }}>A new random avatar each click.</p></div></div>
              <div className="field"><label htmlFor="pName">Name</label><input className="input" id="pName" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div className="field"><label htmlFor="pEmail">Email</label><input className="input" id="pEmail" disabled value={user.email} /></div>
              <Note id="profileMsg" msg={msg.profile} />
              <button className="btn primary" id="saveProfile" onClick={saveProfile}>Save changes</button>
            </section>
          )}
          {sec === 'password' && (
            <section className="card">
              <h2>Password</h2><p className="hint">Changing it signs you out on every other device.</p>
              {([['cur', 'Current password', 'current-password'], ['next', 'New password', 'new-password'], ['again', 'Confirm new password', 'new-password']] as const).map(([k, l, ac]) => (
                <div className="field" key={k}><label htmlFor={`pw-${k}`}>{l}</label><input className="input" id={`pw-${k}`} type="password" autoComplete={ac} value={pw[k]} onChange={(e) => setPw({ ...pw, [k]: e.target.value })} /></div>
              ))}
              <Note id="pwMsg" msg={msg.password} />
              <button className="btn primary" id="savePw" onClick={savePw}>Change password</button>
            </section>
          )}
          {sec === 'prefs' && (
            <section className="card">
              <h2>Preferences</h2><p className="hint">Defaults used when the builder opens.</p>
              <div className="field"><label htmlFor="prUi">Workspace</label><select className="input" id="prUi" value={prefs.ui} onChange={(e) => setPrefs({ ...prefs, ui: e.target.value })}><option value="studio">Studio (3D bench first)</option><option value="code">Code (VS Code style, files and tabs)</option></select></div>
              <div className="field"><label htmlFor="prTheme">Theme</label><select className="input" id="prTheme" value={prefs.theme} onChange={(e) => setPrefs({ ...prefs, theme: e.target.value })}><option value="light">Light (cream)</option><option value="dark">Dark</option></select></div>
              <div className="field"><label htmlFor="prStyle">Parts style</label><select className="input" id="prStyle" value={prefs.style} onChange={(e) => setPrefs({ ...prefs, style: e.target.value })}><option value="realistic">Realistic</option><option value="illustrated">Illustrated</option></select></div>
              <div className="field"><label htmlFor="prLang">Code language (boards that run both)</label><select className="input" id="prLang" value={prefs.lang} onChange={(e) => setPrefs({ ...prefs, lang: e.target.value })}><option value="cpp">C++ (Arduino)</option><option value="python">Python</option></select></div>
              <div className="field"><label htmlFor="prMat">Bench mat</label><select className="input" id="prMat" value={prefs.mat} onChange={(e) => setPrefs({ ...prefs, mat: e.target.value })}>{MATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <Note id="prMsg" msg={msg.prefs} />
              <button className="btn primary" id="savePrefs" onClick={savePrefs}>Save preferences</button>
            </section>
          )}
          {sec === 'danger' && (
            <section className="card danger-zone">
              <h2>Delete account</h2><p className="hint">Permanently deletes your account and all <b>{projectCount}</b> projects. This cannot be undone.</p>
              <div className="field"><label htmlFor="delPw">Password</label><input className="input" id="delPw" type="password" autoComplete="current-password" value={del.pw} onChange={(e) => setDel({ ...del, pw: e.target.value })} /></div>
              <div className="field"><label htmlFor="delConfirm">Type DELETE to confirm</label><input className="input" id="delConfirm" autoComplete="off" value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} /></div>
              <Note id="delMsg" msg={msg.danger} />
              <button className="btn danger solid" id="deleteAccount" onClick={deleteAccount}>Delete my account</button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ page
function ProfilePage() {
  const [user, setUser] = useState<User | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'projects' | 'settings'>(location.hash === '#settings' ? 'settings' : 'projects');
  const [menuOpen, setMenuOpen] = useState(false);
  const { ask, dialog } = useDialog();
  useEffect(() => {
    (async () => {
      const u: User | null = await me();
      if (!u) { location.href = `/login?next=${encodeURIComponent('/profile')}`; return; }
      if (u.prefs.theme) document.documentElement.dataset.theme = u.prefs.theme;
      setUser(u);
      setProjects(await api('/projects'));
    })().catch((e) => setError(errText(e)));
  }, []);
  useEffect(() => { const close = () => setMenuOpen(false); document.addEventListener('click', close); return () => document.removeEventListener('click', close); }, []);
  const showTab = (t: 'projects' | 'settings') => { setTab(t); history.replaceState(null, '', t === 'settings' ? '#settings' : location.pathname); };
  if (error) return <div className="wrap"><div className="empty">Could not load your projects: {error}</div></div>;
  if (!user) return null;
  return (
    <>
      <header className="topbar">
        <div className="wrap">
          <a className="brand" href="/"><span className="logo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M12 2l9 5v10l-9 5-9-5V7z" /><path d="M12 22V12M21 7l-9 5-9-5" /></svg></span>OpenBench</a>
          <div className="right">
            <a className="btn primary" href="/app">Open builder</a>
            <div className="menu">
              <button aria-haspopup="true" aria-expanded={menuOpen} onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }}><AvatarImg avatar={user.avatar} name={user.name} /></button>
              <div className="dropdown card" hidden={!menuOpen}>
                <div className="who"><b>{user.name}</b><span>{user.email}</span></div>
                <a href="/profile">My projects</a>
                <button onClick={() => showTab('settings')}>Settings</button>
                <button onClick={() => logout()}>Log out</button>
              </div>
            </div>
          </div>
        </div>
      </header>
      <section className="hero"><div className="wrap">
        <AvatarImg avatar={user.avatar} name={user.name} className="avatar big" />
        <div><h1>{`Hi, ${user.name.split(' ')[0]}`}</h1><div className="meta">{`${user.email} · member since ${new Date(user.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`}</div></div>
        <div className="actions"><button className="btn primary" onClick={() => { location.href = '/app'; }}>+ New project</button></div>
      </div></section>
      <div className="wrap">
        <div className="tabs" role="tablist">
          <button role="tab" data-tab="projects" aria-selected={tab === 'projects'} onClick={() => showTab('projects')}>Projects</button>
          <button role="tab" data-tab="settings" aria-selected={tab === 'settings'} onClick={() => showTab('settings')}>Settings</button>
        </div>
        {tab === 'projects'
          ? (projects ? <Projects projects={projects} setProjects={(fn) => setProjects((p) => fn(p || []))} ask={ask} /> : <div className="panel"><div className="empty">Loading your projects…</div></div>)
          : <Settings user={user} setUser={setUser} projectCount={projects?.length ?? 0} ask={ask} />}
      </div>
      {dialog}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<ProfilePage />);
