import type { ReactNode } from 'react';
import { FiArrowLeft } from 'react-icons/fi';
import { useSEO } from '@/hooks/useSEO';
import { ROUTES } from '@/config/seo';
import { NowGroupRow } from '@/components/NowGroupRow';
import { SheetHeading } from '@/components/SheetHeading';
import { WipeLink } from '@/components/WipeLink';
import { webhookIntro, webhookLessons } from '@/data/webhookPlayground';
import { WebhookPlayground } from '@/playground/webhooks/WebhookPlayground';

function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <WipeLink
      to={to}
      className="label inline-flex min-h-11 items-center gap-2 self-start text-ink-3 transition-colors hover:text-ink"
    >
      <FiArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
      {children}
    </WipeLink>
  );
}

export function Webhooks() {
  useSEO(ROUTES['/playground/webhooks']);

  return (
    <main className="relative" style={{ zIndex: 'var(--z-content)' }}>
      <div className="px-5 pt-10 sm:px-8 lg:pt-16">
        <div className="mx-auto flex w-full max-w-[92rem] flex-col gap-6">
          <BackLink to="/projects">All projects</BackLink>
          <SheetHeading meta="Experiment · 2026" />
          <h1 className="text-[clamp(2.25rem,7vw,4.5rem)] leading-[0.92] font-black tracking-[-0.04em]">
            Webhook playground<span className="text-red">.</span>
          </h1>
          <div className="flex max-w-prose flex-col gap-4 text-ink-2">
            {webhookIntro.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          <h2 className="sr-only">Interactive demo</h2>
          <div className="mt-4">
            <WebhookPlayground />
          </div>
        </div>
      </div>

      <section id="lessons" className="px-5 sm:px-8">
        <div className="mx-auto flex w-full max-w-[92rem] flex-col gap-14 py-16 sm:py-20 lg:py-28">
          <SheetHeading title={webhookLessons.title} description={webhookLessons.description} />
          <div>
            {webhookLessons.entries.map((entry) => (
              <NowGroupRow key={entry.label} label={entry.label}>
                <div className="flex max-w-prose flex-col gap-4 text-ink-2">
                  {entry.body.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
              </NowGroupRow>
            ))}
          </div>
          <div className="flex flex-col gap-4 border-t border-line pt-6">
            <p className="text-ink-2">
              If you spot something I still got wrong,{' '}
              <WipeLink
                to="/#contact"
                className="text-ink underline decoration-line-3 underline-offset-4 transition-colors hover:text-red-ink"
              >
                let me know
              </WipeLink>
              .
            </p>
            <BackLink to="/projects">All projects</BackLink>
          </div>
        </div>
      </section>
    </main>
  );
}
