/**
 * Single source of truth for per-route SEO meta. Imported by the client-side
 * `useSEO` hook (live SPA updates) and by `scripts/prerender.ts` (static build
 * output). Plain data + pure helpers only — no DOM access — so it is safe in
 * both the browser and Node.
 */

export const SITE_NAME = 'Kim Roland Berame';
export const SITE_URL = 'https://www.kimrolx.com';
export const OG_IMAGE = 'https://www.kimrolx.com/og.png';

export type RouteMeta = {
  /** Page title without the site-name/role suffix, e.g. "Gear". */
  title: string;
  description: string;
  /** Route path, e.g. "/", "/now", "/gear". */
  path: string;
  /** Social card for this route; defaults to the site-wide one. */
  image?: { src: string; alt: string };
};

export const ROUTES = {
  '/': {
    title: SITE_NAME,
    description:
      "I'm Kim Roland Berame — a software engineer building full-stack systems based in Cebu City, Philippines.",
    path: '/',
  },
  '/now': {
    title: 'Now',
    description:
      'What Kim Roland Berame is building, learning, and living right now — a standing snapshot of current focus, from side projects to freediving and the gym.',
    path: '/now',
  },
  '/gear': {
    title: 'Gear',
    description:
      'The gear Kim Roland Berame carries and the battlestation he builds on — a working inventory of daily-carry tech, desk setup, and PC build.',
    path: '/gear',
  },
  '/projects': {
    title: 'Projects',
    description:
      'Everything Kim Roland Berame has shipped, studied, or tinkered with — production apps, university work, and experiments.',
    path: '/projects',
  },
  '/skills': {
    title: 'Skills',
    description:
      'The stack Kim Roland Berame builds with — languages, frontend, backend, data, and cloud, mapped as an interactive skill constellation from a single core outward.',
    path: '/skills',
  },
  '/playground/webhooks': {
    title: 'Webhook Playground',
    description:
      'An interactive playground for webhook retries, duplicates and timeouts. Break it, then see how a payment event still gets counted once.',
    path: '/playground/webhooks',
    image: {
      src: `${SITE_URL}/og-webhooks.png`,
      alt: 'Webhook playground: the same payment event delivered three times, credited once',
    },
  },
} satisfies Record<string, RouteMeta>;

export type ResolvedMeta = {
  fullTitle: string;
  canonical: string;
  description: string;
  image: string;
  imageAlt: string;
};

/** Every head meta tag a route rewrites, and the resolved field that feeds it. Shared by `useSEO` and the prerender. */
export const META_TAGS = [
  { attr: 'name', key: 'description', field: 'description' },
  { attr: 'property', key: 'og:title', field: 'fullTitle' },
  { attr: 'property', key: 'og:description', field: 'description' },
  { attr: 'property', key: 'og:url', field: 'canonical' },
  { attr: 'property', key: 'og:image', field: 'image' },
  { attr: 'property', key: 'og:image:alt', field: 'imageAlt' },
  { attr: 'name', key: 'twitter:title', field: 'fullTitle' },
  { attr: 'name', key: 'twitter:description', field: 'description' },
  { attr: 'name', key: 'twitter:image', field: 'image' },
] as const satisfies readonly { attr: 'name' | 'property'; key: string; field: keyof ResolvedMeta }[];

/** Applies the title + canonical conventions shared by the hook and the build script. */
export function resolveMeta(route: RouteMeta): ResolvedMeta {
  const fullTitle =
    route.path === '/' ? `${route.title} — Software Engineer` : `${route.title} — ${SITE_NAME}`;
  const canonical = route.path === '/' ? `${SITE_URL}/` : `${SITE_URL}${route.path}`;
  return {
    fullTitle,
    canonical,
    description: route.description,
    image: route.image?.src ?? OG_IMAGE,
    imageAlt: route.image?.alt ?? `${SITE_NAME} — Software Engineer`,
  };
}
