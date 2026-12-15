import type { ToolApprovalRequest } from '../../../types/bridge';
import styles from './ToolApprovalCard.module.scss';
import { studioNext } from '../studio/next/flags';
import { HugeiconsIcon } from '@hugeicons/react';
import { Shield01Icon } from '@hugeicons/core-free-icons';

type ToolApprovalCardProps = {
  request: ToolApprovalRequest | null;
  pendingCount?: number;
  onAllowOnce: () => void;
  onAlwaysAllow: () => void;
  onDeny: () => void;
};

function getModelLabel(request: ToolApprovalRequest): string {
  return request.modelName || request.modelId || 'this model';
}

function getToolLabel(toolName: string): string {
  return toolName.replace(/_/g, ' ');
}

function shortenSubject(subject: string, workspacePath: string): string {
  const trimmed = subject.trim();
  const workspace = workspacePath.trim().replace(/[\\/]+$/, '');
  if (!trimmed || !workspace) return trimmed;

  return trimmed
    .replaceAll(workspace, '.')
    .replaceAll(workspace.replace(/ /g, '\\ '), '.');
}

export function ToolApprovalCard({ request, pendingCount = 0, onAllowOnce, onAlwaysAllow, onDeny }: ToolApprovalCardProps) {
  if (!request) return null;

  const queuedCount = Math.max(0, pendingCount - 1);
  const modelLabel = getModelLabel(request);
  const toolLabel = getToolLabel(request.toolName);
  const subject = request.subject ? shortenSubject(request.subject, request.workspacePath) : '';
  const question = request.title;
  const permissionLabel = request.permissionLabel || `${toolLabel} requests`;
  const alwaysAllowTitle = `Future ${permissionLabel} from ${modelLabel} will run without asking.`;

  // The test build's calmer card: a shield tile, the whole command, the reason in plain words, Deny apart from the rest.
  const calm = studioNext('auto');

  return (
    <div className={calm ? `${styles.approval} ${styles.calm}` : styles.approval} role="group" aria-label={question}>
      <div className={styles.header}>
        {calm ? <span className={styles.shield} aria-hidden="true"><HugeiconsIcon icon={Shield01Icon} size={16} strokeWidth={1.8} /></span> : null}
        <div className={styles.headerText}>
          <span className={styles.kicker}>Tool approval · {modelLabel}</span>
          <span className={styles.title}>{question}</span>
        </div>
        {queuedCount > 0 ? <span className={styles.queueBadge}>{queuedCount} queued</span> : null}
      </div>

      <div className={styles.requestLine}>
        <span className={styles.tool}>{toolLabel}</span>
        {subject ? <code className={`${styles.subject} ${studioNext('auto') ? styles.subjectFull : ''}`} title={request.subject}>{subject}</code> : null}
      </div>

      {request.autoReason ? (
        <div className={styles.scopeNote}>Auto asks because {request.autoReason}.</div>
      ) : null}

      {request.canAlwaysAllow && !calm ? (
        <div className={styles.scopeNote}>Always allow means future <strong>{permissionLabel}</strong> from <strong>{modelLabel}</strong> will not ask again.</div>
      ) : null}

      <div className={styles.actions}>
        <button type="button" className={styles.danger} onClick={onDeny}>Deny</button>
        {request.canAlwaysAllow ? (
          <button
            type="button"
            className={styles.secondary}
            onClick={onAlwaysAllow}
            title={alwaysAllowTitle}
          >
            {calm ? 'Always allow' : request.alwaysAllowLabel}
          </button>
        ) : null}
        <button type="button" className={styles.primary} onClick={onAllowOnce}>Allow once</button>
      </div>
    </div>
  );
}
