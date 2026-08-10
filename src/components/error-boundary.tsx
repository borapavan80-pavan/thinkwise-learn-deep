import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { reportLovableError } from "@/lib/lovable-error-reporting";

interface Props {
  children: ReactNode;
  label?: string;
  fallback?: (reset: () => void, error: Error) => ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", this.props.label ?? "app", error, info.componentStack);
    reportLovableError(error, { boundary: this.props.label ?? "app" });
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(this.reset, error);
    return (
      <div className="m-4 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
        <p className="font-medium text-foreground">Something went wrong here.</p>
        <p className="mt-1 text-muted-foreground">
          The rest of ThinkWise is still working — you can retry this section.
        </p>
        <Button type="button" size="sm" className="mt-3" onClick={this.reset}>
          Try again
        </Button>
      </div>
    );
  }
}
