import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OG_IMAGE, ROUTES, resolveMeta, SITE_URL } from './seo.ts';

test('home resolves with Software Engineer suffix and root canonical', () => {
  const m = resolveMeta(ROUTES['/']);
  assert.equal(m.fullTitle, 'Kim Roland Berame — Software Engineer');
  assert.equal(m.canonical, 'https://www.kimrolx.com/');
});

test('subpage resolves with site-name suffix and path canonical (no trailing slash)', () => {
  const m = resolveMeta(ROUTES['/now']);
  assert.equal(m.fullTitle, 'Now — Kim Roland Berame');
  assert.equal(m.canonical, 'https://www.kimrolx.com/now');
});

test('gear route present with a non-empty description', () => {
  assert.equal(ROUTES['/gear'].title, 'Gear');
  assert.ok(ROUTES['/gear'].description.length > 20);
});

test('skills route present with a non-empty description', () => {
  assert.equal(ROUTES['/skills'].title, 'Skills');
  assert.ok(ROUTES['/skills'].description.length > 20);
});

test('skills subpage resolves with site-name suffix and path canonical', () => {
  const m = resolveMeta(ROUTES['/skills']);
  assert.equal(m.fullTitle, 'Skills — Kim Roland Berame');
  assert.equal(m.canonical, 'https://www.kimrolx.com/skills');
});

test('SITE_URL has no trailing slash', () => {
  assert.equal(SITE_URL.endsWith('/'), false);
});

test('projects route resolves with path canonical', () => {
  assert.equal(ROUTES['/projects'].title, 'Projects');
  assert.ok(ROUTES['/projects'].description.length > 20);
  const m = resolveMeta(ROUTES['/projects']);
  assert.equal(m.fullTitle, 'Projects — Kim Roland Berame');
  assert.equal(m.canonical, 'https://www.kimrolx.com/projects');
});

test('webhook playground resolves its own social card, other routes keep the default', () => {
  const m = resolveMeta(ROUTES['/playground/webhooks']);
  assert.equal(m.fullTitle, 'Webhook Playground — Kim Roland Berame');
  assert.equal(m.canonical, 'https://www.kimrolx.com/playground/webhooks');
  assert.equal(m.image, 'https://www.kimrolx.com/og-webhooks.png');
  assert.equal(resolveMeta(ROUTES['/now']).image, OG_IMAGE);
});
