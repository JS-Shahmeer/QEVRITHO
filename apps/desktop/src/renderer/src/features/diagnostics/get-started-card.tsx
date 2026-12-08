import type { ReactNode } from 'react';
import { CheckCircle2, Circle, CircleAlert, Loader2, Rocket } from 'lucide-react';
import { Link } from 'react-router';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { useDiagnostics, useProjects, useProviders, useRecentRuns } from '../../lib/queries';
import { firstRunComplete, firstRunSteps, type StepState } from './first-run';

const ICON: Record<StepState, ReactNode> = {
  done: <CheckCircle2 className="size-4 text-success" aria-hidden="true" />,
  todo: <Circle className="size-4 text-faint" aria-hidden="true" />,
  problem: <CircleAlert className="size-4 text-danger" aria-hidden="true" />,
  checking: <Loader2 className="size-4 animate-spin text-muted" aria-hidden="true" />,
};

const STATE_TEXT: Record<StepState, string> = {
  done: 'Done',
  todo: 'To do',
  problem: 'Needs attention',
  checking: 'Checking',
};

/** First-run checklist on the Dashboard; it disappears once every step is done. */
export function GetStartedCard() {
  const diagnostics = useDiagnostics();
  const providers = useProviders();
  const projects = useProjects();
  const runs = useRecentRuns();
  const steps = firstRunSteps({
    diagnostics: diagnostics.data,
    providers: providers.data?.length,
    projects: projects.data?.length,
    runs: runs.data?.length,
  });
  if (firstRunComplete(steps)) return null;
  return (
    <Card aria-labelledby="start-heading">
      <CardHeader
        id="start-heading"
        title="Get started"
        icon={<Rocket className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody>
        <ol className="divide-y divide-border" data-testid="get-started">
          {steps.map((step) => (
            <li
              key={step.id}
              className="flex items-center justify-between gap-4 py-2.5"
              data-step={step.id}
              data-state={step.state}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5">{ICON[step.state]}</span>
                <div className="min-w-0">
                  <p className="font-medium">
                    {step.title}
                    <span className="sr-only"> ({STATE_TEXT[step.state]})</span>
                  </p>
                  <p className="text-muted">{step.hint}</p>
                </div>
              </div>
              {step.state !== 'done' && (
                <Link to={step.to} className="shrink-0 text-xs text-accent hover:underline">
                  {step.action}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
