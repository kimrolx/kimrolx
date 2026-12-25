import { Component, type ReactNode } from 'react';
import { Button } from '@/components/base-components/button';

type PageErrorBoundaryProps = { children: ReactNode };

/** Keeps the site chrome alive when a page crashes or its lazy chunk is gone after a deploy. */
export class PageErrorBoundary extends Component<PageErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="relative min-h-dvh px-5 pt-10 sm:px-8 lg:pt-16" style={{ zIndex: 'var(--z-content)' }}>
        <div role="alert" className="flex max-w-prose flex-col items-start gap-6">
          <h1 className="text-[clamp(1.75rem,4.5vw,2.75rem)] font-extrabold tracking-[-0.04em]">
            This page didn't load
          </h1>
          <p className="text-ink-2">
            The site may have been updated while this tab was open. Reloading usually fixes it.
          </p>
          <Button onClick={() => window.location.reload()}>Reload page</Button>
        </div>
      </main>
    );
  }
}
