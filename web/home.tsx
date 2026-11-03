// Home page: show the signed-in user's avatar (or log in / sign up) in the top bar.
// The page itself is static HTML; the account slot is a React component.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { me } from './api.js';
import { avatarSvg } from './avatar.js';
import { heroArt, anatomyArt, animateArt } from './art.js';

interface User { name: string; avatar: { seed: string; palette: number }; prefs?: { theme?: string } }

function Account() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    me().then((u: User | null) => {
      if (!u) return;
      if (u.prefs?.theme) document.documentElement.dataset.theme = u.prefs.theme;
      setUser(u);
    }).catch(() => { /* server without database: keep the log in buttons */ });
  }, []);
  if (!user) return <><a className="btn" href="/login">Log in</a><a className="btn primary" href="/signup">Sign up</a></>;
  return (
    <>
      <a className="btn" href="/profile">My projects</a>
      <a className="avatar" href="/profile" title={user.name} dangerouslySetInnerHTML={{ __html: avatarSvg(user.avatar, user.name) }} />
    </>
  );
}

document.getElementById('heroArt')!.innerHTML = heroArt();
document.getElementById('anatomyArt')!.innerHTML = anatomyArt();
animateArt();
document.getElementById('year')!.textContent = String(new Date().getFullYear());
createRoot(document.getElementById('account')!).render(<Account />);
