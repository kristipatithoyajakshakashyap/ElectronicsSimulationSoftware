// Log in / sign up form (one page, two modes). After success the user goes to ?next= (or the profile).
import { api, nextUrl } from './api.js';
import { heroArt, animateArt } from './art.js';

document.getElementById('sideArt').innerHTML = heroArt();
animateArt();

const signup = document.body.dataset.mode === 'signup';
const $ = (id) => document.getElementById(id);
const next = nextUrl(signup ? '/app' : '/profile');
const q = next !== '/profile' ? `?next=${encodeURIComponent(next)}` : '';

$('title').textContent = signup ? 'Create your account' : 'Welcome back';
$('sub').textContent = signup ? 'Free, and your projects are saved automatically.' : 'Log in to open your bench and projects.';
$('submit').textContent = signup ? 'Create account' : 'Log in';
$('nameField').hidden = !signup;
$('password').autocomplete = signup ? 'new-password' : 'current-password';
$('alt').innerHTML = signup ? `Already have an account? <a href="/login${q}">Log in</a>` : `New to OpenBench? <a href="/signup${q}">Create an account</a>`;
$('show').onclick = () => {
  const p = $('password');
  p.type = p.type === 'password' ? 'text' : 'password';
  $('show').textContent = p.type === 'password' ? 'Show' : 'Hide';
};
(signup ? $('name') : $('email')).focus();

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('name').value.trim(), email = $('email').value.trim(), password = $('password').value;
  const msg = $('msg');
  msg.textContent = '';
  if (signup && !name) return (msg.textContent = 'Enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return (msg.textContent = 'Enter a valid email address.');
  if (password.length < 8) return (msg.textContent = signup ? 'Use a password of at least 8 characters.' : 'Enter your password.');
  $('submit').disabled = true;
  try {
    await api(signup ? '/auth/signup' : '/auth/login', { method: 'POST', body: signup ? { name, email, password } : { email, password } });
    location.href = next;
  } catch (err) {
    msg.textContent = err.message;
    $('submit').disabled = false;
  }
});
