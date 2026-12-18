import React from 'react';
import { Button } from './controls';
import { EmptyState } from './layout';
import { web } from './platform';

/** Keeps a crash inside one screen. `fallback(retry)` replaces the standard message. */
export class ErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error(error, info?.componentStack);
  }

  retry = () => this.setState({ failed: false });

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback) return this.props.fallback(this.retry);
    return (
      <EmptyState
        icon="refresh"
        title="This page stopped working"
        text="Your cards are safe. Reloading usually fixes it."
        // A page that failed to download can only be fetched again by reloading.
        action={<Button label={web ? 'Reload' : 'Try again'} onPress={web ? () => window.location.reload() : this.retry} />}
      />
    );
  }
}
