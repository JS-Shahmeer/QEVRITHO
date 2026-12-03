import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge, StatusDot } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Dialog, DialogContent } from '../components/ui/dialog';
import { Field, Input, Select } from '../components/ui/field';
import { Kbd } from '../components/ui/kbd';
import { DetailList, Page } from '../components/ui/page';
import { StatePanel, type PanelState } from '../components/ui/state-panel';
import { Tooltip } from '../components/ui/tooltip';

const SEVERITIES = [
  ['Critical', 'var(--severity-critical)'],
  ['High', 'var(--severity-high)'],
  ['Medium', 'var(--severity-medium)'],
  ['Low', 'var(--severity-low)'],
  ['Info', 'var(--severity-info)'],
] as const;

const STATES: readonly PanelState[] = [
  'empty',
  'loading',
  'error',
  'unavailable',
  'not-implemented',
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="flex flex-wrap items-start gap-3">{children}</CardBody>
    </Card>
  );
}

/** Development-only reference of every component and state (DESIGN_SYSTEM §7). Not in production builds. */
export function DevUiPage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  return (
    <Page
      title="UI reference"
      description="Every component and state, for development builds only."
    >
      <Section title="Buttons">
        <Button variant="primary">
          <Plus className="size-4" aria-hidden="true" />
          Primary
        </Button>
        <Button>Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button variant="primary" disabled>
          Disabled
        </Button>
        <Button size="sm">Small</Button>
      </Section>
      <Section title="Badges and status">
        <Badge>Neutral</Badge>
        <Badge tone="accent">Accent</Badge>
        <Badge tone="agent">Agent</Badge>
        <Badge tone="success">Passed</Badge>
        <Badge tone="warning">Awaiting approval</Badge>
        <Badge tone="danger">Failed</Badge>
        <StatusDot tone="agent" label="Live" pulse />
        <StatusDot tone="success" label="Running" />
        {SEVERITIES.map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-1.5 text-xs" style={{ color }}>
            <span
              className="size-2 rounded-full"
              style={{ background: color }}
              aria-hidden="true"
            />
            {label}
          </span>
        ))}
      </Section>
      <Section title="Inputs">
        <div className="grid w-72 gap-3">
          <Field label="Text" hint="A hint in the faint tone.">
            <Input placeholder="Placeholder" />
          </Field>
          <Field label="Select">
            <Select defaultValue="b">
              <option value="a">Option A</option>
              <option value="b">Option B</option>
            </Select>
          </Field>
        </div>
      </Section>
      <Section title="Overlays">
        <Tooltip content="Tooltip text" side="top">
          <Button>Hover for tooltip</Button>
        </Tooltip>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <Button
            onClick={() => {
              setDialogOpen(true);
            }}
          >
            Open dialog
          </Button>
          <DialogContent title="Dialog title" description="Dialogs trap focus and close on Escape.">
            <div className="flex justify-end gap-2 p-5">
              <Button
                variant="primary"
                onClick={() => {
                  setDialogOpen(false);
                }}
              >
                Close
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        <span className="text-muted">
          Shortcut <Kbd>Ctrl K</Kbd>
        </span>
      </Section>
      <Section title="Details">
        <DetailList
          items={[
            ['Duration', '00:04:12'],
            ['Cost', '$0.42'],
          ]}
        />
      </Section>
      <div className="grid grid-cols-2 gap-4">
        {STATES.map((state) => (
          <StatePanel key={state} state={state} title={`State: ${state}`}>
            Explanation of what is going on.
          </StatePanel>
        ))}
      </div>
    </Page>
  );
}
