import { AUTHORIZATION_STATEMENT } from '@qevritho/contracts';
import { TriangleAlert } from 'lucide-react';
import { Checkbox, Field, Textarea } from '../../components/ui/field';

export interface ScopeDraft {
  allowedOrigins: string;
  excludedPaths: string;
  confirmed: boolean;
}

/**
 * The allowlist and the authorization statement. The agent may only visit the listed sites; the
 * user must confirm, in their own click, that they're allowed to test them.
 */
export function ScopeFields({
  draft,
  onChange,
  production,
}: {
  draft: ScopeDraft;
  onChange: (next: ScopeDraft) => void;
  production: boolean;
}) {
  return (
    <div className="grid gap-4">
      <Field
        label="Allowed sites"
        hint="One per line, like https://shop.example.com. The agent never leaves these sites."
      >
        <Textarea
          name="allowed-origins"
          value={draft.allowedOrigins}
          onChange={(e) => {
            onChange({ ...draft, allowedOrigins: e.target.value });
          }}
          spellCheck={false}
          required
        />
      </Field>
      <Field
        label="Never visit these paths"
        hint="Optional. One per line, like /admin or /account/delete."
      >
        <Textarea
          name="excluded-paths"
          value={draft.excludedPaths}
          onChange={(e) => {
            onChange({ ...draft, excludedPaths: e.target.value });
          }}
          spellCheck={false}
          className="min-h-14"
        />
      </Field>
      {production && (
        <p className="flex gap-2 rounded-control border border-warning/30 bg-warning/10 px-3 py-2 text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          This is a production site with real users and data. QEVRITHO will avoid purchases,
          deletions and other changes there, and will ask you before anything risky.
        </p>
      )}
      <Checkbox
        name="confirm-authorized"
        checked={draft.confirmed}
        onChange={(e) => {
          onChange({ ...draft, confirmed: e.target.checked });
        }}
        label={AUTHORIZATION_STATEMENT}
      />
    </div>
  );
}
