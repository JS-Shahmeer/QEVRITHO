import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../components/ui/button';
import { Field, Input, Select } from '../components/ui/field';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { EnvironmentCard, EnvironmentFields } from '../features/projects/environment-card';
import {
  PROJECT_TYPES,
  type EnvironmentKindValue,
  type ProjectTypeValue,
} from '../features/projects/form-bits';
import { FormDialog } from '../features/projects/form-dialog';
import { RunsCard } from '../features/runs/runs-card';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invoke } from '../lib/ipc';
import { queryKeys, useProject, useProjectMutation } from '../lib/queries';

type DialogName = 'edit' | 'delete' | 'add-env';

export function ProjectDetailPage() {
  const { projectId = '' } = useParams();
  const query = useProject(projectId);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<DialogName>();
  const close = () => {
    setDialog(undefined);
  };

  if (query.isPending) {
    return (
      <Page title="Project">
        <StatePanel state="loading" title="Loading project…" />
      </Page>
    );
  }
  if (query.isError) {
    return (
      <Page title="Project">
        <QueryErrorPanel error={query.error} what="This project" />
      </Page>
    );
  }

  const { project, environments } = query.data;
  return (
    <Page
      title={project.name}
      {...(project.description === undefined ? {} : { description: project.description })}
      actions={
        <div className="flex gap-2">
          <Button
            onClick={() => {
              setDialog('edit');
            }}
          >
            <Pencil className="size-4" aria-hidden="true" />
            Edit
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setDialog('delete');
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Delete project
          </Button>
        </div>
      }
    >
      <Link to="/projects" className="-mt-4 flex items-center gap-1 text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All projects
      </Link>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Environments</h2>
        <Button
          size="sm"
          onClick={() => {
            setDialog('add-env');
          }}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Add environment
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {environments.map((env) => (
          <EnvironmentCard key={env.id} env={env} canDelete={environments.length > 1} />
        ))}
      </div>
      <RunsCard projectId={project.id} environments={environments} />

      {dialog === 'edit' && (
        <EditProjectDialog
          project={{
            id: project.id,
            name: project.name,
            description: project.description ?? '',
            projectType: project.projectType,
          }}
          onClose={close}
        />
      )}
      {dialog === 'delete' && (
        <DeleteProjectDialog
          projectId={project.id}
          name={project.name}
          onClose={close}
          onDeleted={() => {
            void navigate('/projects');
          }}
        />
      )}
      {dialog === 'add-env' && <AddEnvironmentDialog projectId={project.id} onClose={close} />}
    </Page>
  );
}

function EditProjectDialog({
  project,
  onClose,
}: {
  project: { id: string; name: string; description: string; projectType: string };
  onClose: () => void;
}) {
  const update = useProjectMutation('projects.update');
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [projectType, setProjectType] = useState(project.projectType);
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Edit project"
      submitLabel="Save"
      busy={update.isPending}
      error={update.error?.message}
      onSubmit={() => {
        update.mutate(
          {
            projectId: project.id,
            name,
            description,
            projectType: projectType as ProjectTypeValue,
          },
          { onSuccess: onClose },
        );
      }}
    >
      <Field label="Project name">
        <Input
          name="project-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
          required
          maxLength={120}
        />
      </Field>
      <Field label="Description">
        <Input
          name="project-description"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
          }}
          maxLength={2000}
        />
      </Field>
      <Field label="Kind of site">
        <Select
          value={projectType}
          onChange={(e) => {
            setProjectType(e.target.value);
          }}
        >
          {PROJECT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
          {!PROJECT_TYPES.some((t) => t.value === projectType) && (
            <option value={projectType}>{projectType}</option>
          )}
        </Select>
      </Field>
    </FormDialog>
  );
}

function DeleteProjectDialog({
  projectId,
  name,
  onClose,
  onDeleted,
}: {
  projectId: string;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const client = useQueryClient();
  // Leave the page before refreshing: refetching the deleted project would swap this page for
  // "not found" and unmount the dialog mid-flight.
  const remove = useMutation({
    mutationFn: (payload: { projectId: string; confirmName: string }) =>
      invoke('projects.delete', payload),
    onSuccess: async () => {
      client.removeQueries({ queryKey: ['projects.get', projectId] });
      onDeleted();
      await client.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
  const [confirmName, setConfirmName] = useState('');
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Delete ${name}?`}
      description="All its environments, test logins, runs, findings and evidence are deleted from this computer. This can't be undone."
      submitLabel="Delete project"
      submitVariant="danger"
      busy={remove.isPending}
      canSubmit={confirmName.trim() === name}
      error={remove.error?.message}
      onSubmit={() => {
        remove.mutate({ projectId, confirmName });
      }}
    >
      <Field label={`Type "${name}" to confirm`}>
        <Input
          name="confirm-name"
          value={confirmName}
          onChange={(e) => {
            setConfirmName(e.target.value);
          }}
          autoComplete="off"
        />
      </Field>
    </FormDialog>
  );
}

function AddEnvironmentDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const add = useProjectMutation('environments.create');
  const [name, setName] = useState('Production');
  const [kind, setKind] = useState<EnvironmentKindValue>('production');
  const [baseUrl, setBaseUrl] = useState('');
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Add environment"
      description="Each environment has its own scope and must be authorized separately."
      submitLabel="Add environment"
      busy={add.isPending}
      error={add.error?.message}
      onSubmit={() => {
        add.mutate({ projectId, name, kind, baseUrl }, { onSuccess: onClose });
      }}
    >
      <EnvironmentFields
        name={name}
        setName={setName}
        kind={kind}
        setKind={setKind}
        baseUrl={baseUrl}
        setBaseUrl={setBaseUrl}
      />
    </FormDialog>
  );
}
